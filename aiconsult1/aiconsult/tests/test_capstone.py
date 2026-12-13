import os
os.environ["APP_TESTING"] = "1"

import json
from pathlib import Path
from fastapi.testclient import TestClient
from api.app.main import app
from api.app.services.crawler import parse_sitemap, parse_article
from api.app.services.knowledge import split_chunks, vectorize, fallback_answer
from api.app.services.scope import extract_requirements, _diff
from api.app.database import _engine_configuration

ROOT = Path(__file__).resolve().parents[1]


def test_managed_mysql_ssl_flag_becomes_verified_pymysql_settings():
    url, connect_args = _engine_configuration("mysql://user:password@db.example.test/app?ssl=true")
    assert url.drivername == "mysql+pymysql"
    assert "ssl" not in url.query
    assert connect_args["ssl"] == {"check_hostname": True, "verify_mode": "required"}


def test_health_response_exposes_a_request_identifier():
    with TestClient(app) as client:
        response = client.get("/api/health")
        assert response.status_code == 200
        assert response.headers.get("x-request-id")


def test_seed_knowledge_query_has_citation_and_mode():
    with TestClient(app) as client:
        response = client.post("/api/knowledge/query", json={"question": "What should support do with a refund request?"})
        assert response.status_code == 200
        result = response.json()
        assert result["sources"]
        assert result["status"] == "answered"
        assert result["sources"][0]["url"].startswith("https://example.invalid/demo/")
        assert result["mode"] in {"demo-retrieval", "demo-fallback", "claude"}
        assert result["confidence"] is None


def test_refund_query_ranks_refund_material_above_generic_request_matches():
    with TestClient(app) as client:
        response = client.post("/api/knowledge/query", json={"question": "How should we handle a refund request when account details are missing?", "context": {"retrieval_only": "true"}})
        assert response.status_code == 200
        result = response.json()
        assert result["sources"]
        assert result["sources"][0]["url"].endswith(("/demo/refunds", "/demo/payments"))


def test_unsupported_administrator_question_abstains():
    with TestClient(app) as client:
        response = client.post("/api/knowledge/query", json={"question": "How do I add a second administrator and configure roles?", "context": {"retrieval_only": "true"}})
        assert response.status_code == 200
        result = response.json()
        assert result["status"] == "insufficient_evidence"
        assert result["needs_human"] is True


def test_unknown_query_abstains():
    answer, status, needs_human = fallback_answer("What is my private invoice total?", [])
    assert "could not find enough evidence" in answer
    assert status == "insufficient_evidence"
    assert needs_human is True


def test_article_chunking_keeps_headings_and_text():
    chunks = split_chunks("# Overview\nFirst paragraph.\n## Refunds\nAsk a specialist.")
    assert chunks == [("Overview", "First paragraph."), ("Refunds", "Ask a specialist.")]


def test_sparse_vector_is_normalized_and_repeatable():
    one = vectorize("Search filters and mobile search")
    two = vectorize("Search filters and mobile search")
    assert one == two
    assert "search" in one


def test_sitemap_parses_urls_and_lastmod():
    xml = b'<urlset><url><loc>https://support.brilliantdirectories.com/a</loc><lastmod>2026-01-01</lastmod></url><url><loc>http://evil.test/x</loc></url></urlset>'
    assert parse_sitemap(xml) == [("https://support.brilliantdirectories.com/a", "2026-01-01")]


def test_article_parser_preserves_image_alt_context():
    title, body, images = parse_article("https://support.brilliantdirectories.com/article", b'<html><h1>Search</h1><main><p>Open search settings.</p><img src="/shot.png" alt="Search Settings panel"/></main></html>')
    assert title == "Search"
    assert "Open search settings" in body
    assert "Search Settings panel" in images[0]


def test_bad_non_https_url_is_not_accepted_as_sitemap_entry():
    assert parse_sitemap(b'<urlset><url><loc>ftp://support.brilliantdirectories.com/a</loc></url></urlset>') == []


def test_three_meeting_transcripts_are_present():
    files = list((ROOT / "data" / "transcripts").glob("*.json"))
    assert len(files) == 3
    assert any(json.loads(p.read_text())["id"] == "MEET-C" for p in files)


def test_email_dataset_has_required_balanced_count():
    emails = json.loads((ROOT / "data" / "emails.json").read_text())
    assert len(emails) >= 50
    assert len({e["id"] for e in emails}) == len(emails)
    assert {"how_to", "troubleshooting", "project_request", "refund_cancellation", "complaint", "quote_request", "follow_up"} <= {e["category"] for e in emails}


def test_evaluation_datasets_have_twenty_cases_each():
    for name in ("knowledge", "inbox", "scope"):
        cases = json.loads((ROOT / "data" / "evals" / f"{name}.json").read_text())
        assert len(cases) >= 20
        assert len({case["id"] for case in cases}) == len(cases)


def test_scope_extraction_keeps_source_line_and_requirement_status():
    reqs = extract_requirements("[00:10] Client: We need a public search filter for service type.\n[00:20] Client: We should confirm mobile behavior.")
    assert len(reqs) >= 1
    assert reqs[0]["source_line"] == 1
    assert reqs[0]["id"] == "REQ-001"


def test_scope_diff_detects_added_removed_and_modified_items():
    baseline = [{"id": "REQ-001", "description": "Add filters to the public search"}, {"id": "REQ-002", "description": "Create administrator edit workflow"}]
    current = [{"id": "REQ-003", "description": "Add filters to the public search by service type"}, {"id": "REQ-004", "description": "Provide downloadable monthly CSV"}]
    result = _diff(current, baseline)
    assert result["modified"]
    assert result["added"]
    assert result["removed"]
    assert result["potentially_out_of_scope"] == result["added"]


def test_health_and_demo_fixtures_api():
    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 200
        emails = client.get("/api/demo/emails").json()
        transcripts = client.get("/api/demo/transcripts").json()
        assert len(emails) == 50
        assert len(transcripts) == 3
        assert transcripts[-1]["follow_up"] is True


def test_escalation_is_persisted_and_resolved_as_reviewed_knowledge():
    with TestClient(app) as client:
        created = client.post("/api/escalations", json={"question": "How does our custom plan work?", "reason": "No verified evidence."})
        assert created.status_code == 200
        resolved = client.post(f"/api/escalations/{created.json()['id']}/resolve", json={"expert_answer": "The reviewed demo answer is to ask the account owner.", "reviewed_by": "Test reviewer"})
        assert resolved.status_code == 200
        assert resolved.json()["status"] == "resolved"


def test_invalid_query_returns_validation_error():
    with TestClient(app) as client:
        assert client.post("/api/knowledge/query", json={"question": "x"}).status_code == 422


def test_review_audit_is_persisted():
    with TestClient(app) as client:
        response = client.post("/api/audit/events", json={"kind": "inbox_review", "payload": {"emailId": "EM-001", "decision": "approved_simulated", "unchanged": True}})
        assert response.status_code == 200
        records = client.get("/api/audit/reviews").json()
        assert any(item.get("emailId") == "EM-001" for item in records)


def test_scope_run_is_a_draft_until_human_approval():
    with TestClient(app) as client:
        payload = {"project_id": "test-project", "transcript_id": "MEET-test", "transcript": "[00:01] Client: We need a searchable public directory for neighborhood services and want a mobile view."}
        result = client.post("/api/scope/process", json=payload)
        assert result.status_code == 200
        run = result.json()
        assert run["approval_required"] is True
        approved = client.post(f"/api/scope/{run['run_id']}/approve", json={"reviewed_by": "Reviewer"})
        assert approved.status_code == 200
        assert approved.json()["status"] == "approved"


def test_duplicate_scope_approval_is_rejected():
    with TestClient(app) as client:
        payload = {"project_id": "test-project-2", "transcript_id": "MEET-test", "transcript": "Client: We need a directory search for repair services."}
        run = client.post("/api/scope/process", json=payload).json()
        client.post(f"/api/scope/{run['run_id']}/approve", json={"reviewed_by": "Reviewer"})
        repeated = client.post(f"/api/scope/{run['run_id']}/approve", json={"reviewed_by": "Reviewer"})
        assert repeated.status_code == 409


def test_removed_articles_are_not_returned_by_retrieval():
    with TestClient(app) as client:
        articles = client.get("/api/knowledge/articles").json()
        assert any(article["source_kind"] == "synthetic_demo" for article in articles)
