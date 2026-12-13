from __future__ import annotations
import hashlib
import os
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from urllib.parse import urlparse
from bs4 import BeautifulSoup
from sqlalchemy.orm import Session
from api.app.services.knowledge import upsert_article

SITEMAP_URL = "https://support.brilliantdirectories.com/support/sitemap.xml"
USER_AGENT = "AI-Tech-Consultant-Capstone/1.0 (+polite incremental documentation indexing)"

def fetch(url: str, retries: int = 3) -> bytes:
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.netloc:
        raise ValueError("Only absolute HTTPS URLs are accepted by the crawler.")
    last_error: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xml;q=0.9,*/*;q=0.5"})
            with urllib.request.urlopen(req, timeout=18) as response:
                if response.status >= 400:
                    raise urllib.error.HTTPError(url, response.status, "HTTP error", response.headers, None)
                return response.read(3_000_000)
        except urllib.error.HTTPError as exc:
            last_error = exc
            if exc.code not in (429, 500, 502, 503, 504) or attempt + 1 >= retries:
                raise
            time.sleep(min(2 ** attempt, 4))
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_error = exc
            if attempt + 1 < retries:
                time.sleep(min(2 ** attempt, 4))
    raise RuntimeError(f"Fetch failed after {retries} attempts: {last_error}")

def parse_sitemap(xml_bytes: bytes) -> list[tuple[str, str | None]]:
    root = ET.fromstring(xml_bytes)
    found: list[tuple[str, str | None]] = []
    for node in root.iter():
        if node.tag.endswith("url"):
            loc = next((c.text for c in node if c.tag.endswith("loc") and c.text), None)
            modified = next((c.text for c in node if c.tag.endswith("lastmod") and c.text), None)
            if loc:
                p = urlparse(loc.strip())
                if p.scheme == "https" and p.netloc == "support.brilliantdirectories.com":
                    found.append((loc.strip(), modified))
    return list(dict.fromkeys(found))

def parse_article(url: str, html: bytes) -> tuple[str, str, list[str]]:
    soup = BeautifulSoup(html, "html.parser")
    for node in soup.select("script,style,nav,footer,header,aside,form"):
        node.decompose()
    title_node = soup.select_one("h1") or soup.title
    title = title_node.get_text(" ", strip=True) if title_node else url.rsplit("/", 1)[-1]
    body_node = soup.select_one("main, article, .article-body, #article-body") or soup.body or soup
    lines: list[str] = []
    images: list[str] = []
    nearby_text = ""
    for node in body_node.find_all(["h1", "h2", "h3", "p", "li", "tr", "img"]):
        if node.name == "img":
            alt = (node.get("alt") or "").strip()
            src = (node.get("src") or node.get("data-src") or "").strip()
            if src:
                from urllib.parse import urljoin
                images.append(f"Image near: {nearby_text or 'No nearby text'} | Alt: {alt or 'No alt text supplied'} | URL: {urljoin(url, src)}")
            continue
        text = " ".join(node.stripped_strings)
        if text:
            nearby_text = text[:400]
            if node.name in {"h1", "h2", "h3"}:
                lines.append(f"## {text}")
            else:
                lines.append(text)
    normalized = "\n".join(lines)
    if not normalized:
        normalized = soup.get_text(" ", strip=True)
    return title[:500], normalized[:100_000], images[:100]

def crawl(db: Session, max_pages: int | None = None, delay: float | None = None) -> dict:
    max_pages = max(1, min(max_pages or int(os.getenv("CRAWL_MAX_PAGES", "20")), 100))
    delay = max(0.25, min(delay if delay is not None else float(os.getenv("CRAWL_DELAY_SECONDS", "1.0")), 15))
    sitemap = parse_sitemap(fetch(SITEMAP_URL))
    selected = sitemap[:max_pages]
    stats = {"discovered": len(sitemap), "selected": len(selected), "added": 0, "updated": 0, "unchanged": 0, "failed": 0, "removed": 0, "image_captions": 0, "complete": len(selected) == len(sitemap), "errors": []}
    seen_urls = {url for url, _ in sitemap}
    caption_budget = 5 if os.getenv("ENABLE_IMAGE_CAPTIONS", "false").lower() == "true" and os.getenv("ANTHROPIC_API_KEY") else 0
    for index, (url, _modified) in enumerate(selected):
        try:
            title, body, images = parse_article(url, fetch(url))
            if caption_budget > 0:
                from api.app.services.vision import describe_image_reference
                for image_index, reference in enumerate(images):
                    if caption_budget <= 0:
                        break
                    caption = describe_image_reference(reference)
                    if caption:
                        images[image_index] = f"{reference} | Vision note (Claude, uncertain): {caption}"
                        stats["image_captions"] += 1
                        caption_budget -= 1
            old = db.query(__import__("api.app.models", fromlist=["Article"]).Article).filter_by(url=url).first()
            _, changed = upsert_article(db, url=url, title=title, body=body, image_context=images, source_kind="crawl")
            if not changed:
                stats["unchanged"] += 1
            elif old is None:
                stats["added"] += 1
            else:
                stats["updated"] += 1
            db.commit()
        except Exception as exc:
            db.rollback()
            stats["failed"] += 1
            stats["errors"].append({"url": url, "error": str(exc)[:240]})
        if index + 1 < len(selected):
            time.sleep(delay)
    if stats["complete"] and stats["failed"] == 0:
        from api.app.models import Article
        for article in db.query(Article).filter_by(source_kind="crawl", active=True).all():
            if article.url not in seen_urls:
                article.active = False
                stats["removed"] += 1
        db.commit()
    return stats
