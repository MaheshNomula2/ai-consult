# API contract

The API is served by FastAPI at `/api`. In local development, Vite proxies requests to port 8000; the user-facing dashboard runs on port 3000. `/docs` and `/openapi.json` are served by the API. All responses include an `X-Request-ID` correlation identifier. Inputs are validated with Pydantic; validation errors use HTTP 422 with FastAPI's standard detail payload. Responses are JSON unless an error is returned.

## Knowledge Brain

`POST /api/knowledge/query` accepts `{"question":"...","top_k":5,"context":{}}`; `question` must be 3–4000 characters and `top_k` 1–12. `context.retrieval_only="true"` forces deterministic evidence-based retrieval rather than optional Claude generation. The response has `answer`, `status`, `sources`, `confidence`, `needs_human`, and `mode`. Each source includes title, URL, section, relevance, and image context. Confidence is currently `null` because it is uncalibrated. `status` can indicate an answer or insufficient evidence; clients must honor `needs_human` and must not turn missing evidence into a product claim.

`GET /api/knowledge/articles` returns active indexed articles. `POST /api/ingestion/run?max_pages=10` starts a bounded crawl (1–100 pages; default 20); temporary network failures are retried and each successful page is committed. The response reports discovered/selected, added/updated/unchanged/failed/removed counts, completion, and per-URL errors. Failed ingestion returns 502; the operation is synchronous and the caller should allow a longer timeout than a knowledge query. `GET /api/ingestion/status` reports the latest recorded run.

`POST /api/escalations` accepts question, reason, and optional evidence, returning an ID and open status. `GET /api/escalations` lists them. `POST /api/escalations/{id}/resolve` accepts an expert answer, reviewer, and optional expiry, and stores a reviewed knowledge record; missing escalation returns 404.

## Inbox integration

The TypeScript client calls `POST /api/knowledge/query` with a 15-second abort timeout. Non-2xx responses and invalid response shapes fail closed: the workflow does not produce a grounded draft when Task 1 is unavailable. Inbox reviews are recorded with `POST /api/audit/events` (kind and payload); `GET /api/audit/reviews` returns recent records. Demo approvals are simulated and never send email.

## Meeting-to-Scope integration

`POST /api/scope/process` accepts `project_id`, `transcript_id`, transcript text, `follow_up`, optional approved baseline ID, and optional change log. It returns a scope run, revision, requirements, estimates, totals, change report, and proposal draft. `POST /api/scope/{run_id}/approve` records a reviewer; missing runs return 404 and already-approved revisions return 409. `GET /api/scope/{project_id}/history` returns prior versions. No endpoint delivers a proposal to a client.

## Operations and limitations

`GET /api/health` checks database connectivity and reports the current model mode. Database unavailability returns 503. A database URL is read only server-side; do not send it to the frontend. Crawler and approval routes are not authentication-protected in this capstone demo and must not be exposed as a production service without authentication, authorization, rate limiting, and audit/privacy review. `X-Request-ID` is generated per response for support correlation; it is not currently persisted in audit records. The crawler's page commits and source hashes make repeated runs incremental, but there is no installed daily scheduler or persistent sitemap cursor. Schedule external runs only after source-policy review and operational setup.