from __future__ import annotations
import hashlib
import json
import math
import re
from collections import Counter
from sqlalchemy import select
from sqlalchemy.orm import Session
from api.app.models import Article, Chunk

STOP = {"the", "and", "for", "with", "that", "this", "from", "your", "you", "are", "can", "how", "what", "when", "where", "does", "have", "into", "will", "would", "about", "then", "them", "they", "their", "our", "not", "but", "use", "using", "please", "help", "do", "we", "should", "request", "requests", "customer", "details"}

def tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]{2,}", text.casefold()) if t not in STOP]

def vectorize(text: str) -> dict[str, float]:
    counts = Counter(tokens(text))
    norm = math.sqrt(sum(v * v for v in counts.values())) or 1.0
    return {k: round(v / norm, 5) for k, v in counts.items()}

def split_chunks(text: str, max_chars: int = 1100) -> list[tuple[str, str]]:
    sections: list[tuple[str, str]] = []
    current_title = "Overview"
    buffer: list[str] = []
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        if line.startswith("#"):
            if buffer:
                sections.append((current_title, " ".join(buffer)))
                buffer = []
            current_title = line.lstrip("# ")[:500] or "Overview"
        else:
            buffer.append(line)
            if len(" ".join(buffer)) > max_chars:
                sections.append((current_title, " ".join(buffer)))
                buffer = []
    if buffer:
        sections.append((current_title, " ".join(buffer)))
    return [(title, body) for title, body in sections if body]

def upsert_article(db: Session, *, url: str, title: str, body: str, image_context: list[str] | None = None, source_kind: str = "crawl") -> tuple[Article, bool]:
    image_context = image_context or []
    digest = hashlib.sha256((title + "\n" + body + "\n" + json.dumps(image_context, sort_keys=True)).encode()).hexdigest()
    article = db.scalar(select(Article).where(Article.url == url))
    changed = article is None or article.content_hash != digest
    if not changed:
        if article is not None:
            article.active = True
        return article, False
    if article is None:
        article = Article(url=url, title=title[:500], body=body, content_hash=digest, source_kind=source_kind, image_context=json.dumps(image_context), active=True)
        db.add(article)
        db.flush()
    else:
        article.title, article.body, article.content_hash = title[:500], body, digest
        article.image_context, article.active, article.source_kind = json.dumps(image_context), True, source_kind
        db.query(Chunk).filter(Chunk.article_id == article.id).delete(synchronize_session=False)
    for index, (section, chunk_text) in enumerate(split_chunks(body)):
        stable = hashlib.sha256(f"{url}|{index}|{section}|{digest}".encode()).hexdigest()[:48]
        db.add(Chunk(article_id=article.id, stable_id=stable, section=section, text=chunk_text, image_context=json.dumps(image_context), sparse_vector=json.dumps(vectorize(chunk_text))))
    db.flush()
    return article, True

def retrieve(db: Session, question: str, top_k: int = 5) -> list[dict]:
    query = vectorize(question)
    qterms = set(tokens(question))
    if not qterms:
        return []
    chunks = db.scalars(select(Chunk).join(Article).where(Article.active.is_(True))).all()
    if not chunks:
        return []
    docs = [(chunk, json.loads(chunk.sparse_vector or "{}")) for chunk in chunks]
    doc_freq = Counter(term for _, vec in docs for term in vec)
    scored = []
    for chunk, vec in docs:
        overlap = sum((1 + math.log(1 + len(docs) / (1 + doc_freq[t]))) for t in qterms if t in vec)
        cosine = sum(qv * vec.get(term, 0.0) for term, qv in query.items())
        lexical = overlap / max(1.0, sum(1 + math.log(1 + len(docs) / (1 + doc_freq[t])) for t in qterms))
        score = 0.65 * cosine + 0.35 * lexical
        if score <= 0:
            continue
        scored.append((score, chunk))
    scored.sort(key=lambda item: item[0], reverse=True)
    out = []
    for score, chunk in scored[:top_k]:
        article = db.get(Article, chunk.article_id)
        if article is not None:
            out.append({"title": article.title, "url": article.url, "section": chunk.section, "text": chunk.text, "relevance": round(min(score, 1.0), 4), "image_context": json.loads(chunk.image_context or "[]")})
    return out

def fallback_answer(question: str, results: list[dict]) -> tuple[str, str, bool]:
    if not results or results[0]["relevance"] < 0.045:
        return ("I could not find enough evidence in the indexed knowledge to answer this safely. Please add context or ask a product expert.", "insufficient_evidence", True)
    passages = [r["text"].strip() for r in results[:2]]
    answer = "Based on the indexed material: " + " ".join(passages)
    answer += "\n\nThis is a demo-mode extract from retrieved material, not an independently verified product policy. Review the cited source before acting."
    return (answer[:2800], "answered", False)
