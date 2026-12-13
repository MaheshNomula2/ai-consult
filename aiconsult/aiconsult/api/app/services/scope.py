from __future__ import annotations
import json
import os
import re
from difflib import SequenceMatcher
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session
from api.app.models import ScopeRun

REQUEST_RE = re.compile(r"\b(need|want|must|should|would like|add|remove|change|improve|support|integrate|launch|deadline|by\s+\w+|require)\b", re.I)

def extract_requirements(transcript: str) -> list[dict]:
    lines = [line.strip() for line in transcript.splitlines() if line.strip()]
    candidates: list[dict] = []
    for idx, line in enumerate(lines):
        cleaned = re.sub(r"^\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*", "", line)
        if REQUEST_RE.search(cleaned) and len(cleaned) > 20:
            text = re.sub(r"^[A-Z][A-Za-z0-9 _-]{0,30}:\s*", "", cleaned).strip()
            if len(text) < 16:
                continue
            req_id = f"REQ-{len(candidates)+1:03d}"
            candidates.append({"id": req_id, "description": text[:600], "source_line": idx + 1, "status": "confirmed" if re.search(r"\b(agree|confirmed|yes,|we will|we'll)\b", cleaned, re.I) else "unclear", "priority": "must-have" if re.search(r"\b(must|required|critical)\b", cleaned, re.I) else "should-have", "acceptance_criteria": "Needs client confirmation; define observable behavior and acceptance evidence.", "inferred": not bool(re.search(r"\b(need|want|must|should|would like|add|remove|change|integrate)\b", cleaned, re.I))})
    return candidates[:50]

def _estimate(text: str) -> dict:
    words = set(re.findall(r"[a-z]+", text.lower()))
    complexity = 1 + len(words & {"integration", "payments", "ai", "search", "migration", "custom", "mobile", "security", "data"})
    low, likely, high = 2 * complexity, 4 * complexity, 7 * complexity
    return {"task": text[:160], "low_hours": low, "likely_hours": likely, "high_hours": high, "assumptions": ["Illustrative planning range, not a quote; validate with an engineer."], "confidence": "low" if complexity >= 4 else "medium"}

def _query_knowledge(question: str) -> dict:
    url = os.getenv("KNOWLEDGE_API_URL", f"http://127.0.0.1:{os.getenv('API_PORT', '8000')}/api/knowledge/query")
    try:
        response = httpx.post(url, json={"question": question, "top_k": 3, "context": {"retrieval_only": "true"}}, timeout=12)
        response.raise_for_status()
        return response.json()
    except Exception as exc:
        return {"answer": "Knowledge service unavailable; feasibility requires expert review.", "status": "service_unavailable", "sources": [], "needs_human": True, "error": str(exc)[:180]}

def _diff(current: list[dict], baseline: list[dict]) -> dict:
    used: set[int] = set()
    added, modified, unchanged = [], [], []
    for req in current:
        ranked = sorted(((SequenceMatcher(None, req["description"].casefold(), old["description"].casefold()).ratio(), i, old) for i, old in enumerate(baseline) if i not in used), reverse=True)
        if ranked and ranked[0][0] >= 0.62:
            score, idx, old = ranked[0]
            used.add(idx)
            if score < 0.92:
                modified.append({"current": req, "baseline": old, "similarity": round(score, 2)})
            else:
                unchanged.append({"current": req, "baseline": old})
        else:
            added.append(req)
    removed = [old for i, old in enumerate(baseline) if i not in used]
    return {"added": added, "modified": modified, "removed": removed, "unchanged": unchanged, "potentially_out_of_scope": added}

def process_scope(db: Session, *, project_id: str, transcript_id: str, transcript: str, follow_up: bool, approved_baseline_id: int | None = None, change_log: dict | None = None) -> dict:
    requirements = extract_requirements(transcript)
    feasible = []
    for req in requirements:
        evidence = _query_knowledge(req["description"])
        req["feasibility"] = "needs_clarification" if evidence.get("needs_human") or not evidence.get("sources") else "documented_capability_requires_human_verification"
        req["feasibility_evidence"] = evidence.get("sources", [])
        feasible.append(req)
    baseline: list[dict] = []
    if approved_baseline_id:
        row = db.get(ScopeRun, approved_baseline_id)
        if row and row.project_id == project_id and row.status == "approved":
            baseline = json.loads(row.payload_json).get("requirements", [])
    else:
        row = db.scalar(select(ScopeRun).where(ScopeRun.project_id == project_id, ScopeRun.status == "approved").order_by(ScopeRun.revision.desc()))
        if row:
            baseline = json.loads(row.payload_json).get("requirements", [])
    change_report = _diff(feasible, baseline) if follow_up and baseline else {"added": [], "modified": [], "removed": [], "unchanged": [], "potentially_out_of_scope": []}
    estimates = [_estimate(req["description"]) for req in feasible]
    totals = {key: sum(t[key] for t in estimates) for key in ("low_hours", "likely_hours", "high_hours")}
    payload = {"project_id": project_id, "transcript_id": transcript_id, "requirements": feasible, "estimates": estimates, "totals": totals, "change_report": change_report, "explicit_change_log": change_log, "scope": {"objective": "Convert the discussed needs into an agreed, verifiable implementation plan.", "deliverables": [r["description"] for r in feasible], "exclusions": ["Unconfirmed requirements", "Unverified commercial commitments", "Any item requiring further feasibility review"], "assumptions": ["Acceptance criteria and delivery date must be confirmed by a human reviewer."], "open_questions": [r["description"] for r in feasible if r["status"] != "confirmed"]}, "proposal": {"summary": "Draft only — requires human approval before sharing.", "effort": totals, "pricing": "Not calculated: hourly rate, currency, tax and commercial approval are not configured.", "approval_required": True}, "approval_required": True, "follow_up": follow_up}
    latest = db.scalar(select(ScopeRun).where(ScopeRun.project_id == project_id).order_by(ScopeRun.revision.desc()))
    revision = latest.revision + 1 if latest else 1
    record = ScopeRun(project_id=project_id, revision=revision, transcript_id=transcript_id, payload_json=json.dumps(payload, ensure_ascii=False), status="draft")
    db.add(record)
    db.commit()
    db.refresh(record)
    payload["run_id"] = record.id
    payload["revision"] = revision
    payload["baseline_used"] = bool(baseline)
    return payload
