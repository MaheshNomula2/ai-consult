# AI Tech Consultant

An evidence-first operations assistant for software businesses: a shared Python Knowledge Brain, a TypeScript Inbox Agent, and a Python Meeting-to-Scope workflow. The included emails, transcripts, and starter knowledge are fictional demo fixtures. The project never sends customer emails or client proposals.

## Run locally

Requirements: Python 3.11+, Node.js 22+, pnpm 11.25+, and internet access only if you want to run the source crawler or Claude provider.

```bash
python3 -m venv .venv
.venv/bin/pip install -e '.[test]'
pnpm install
cp .env.example .env   # optional; fill secrets in the shell/managed secret store, never commit them
pnpm dev
```

Open the local Vite app on port 3000. The Python API listens on 8000 and the Vite development server proxies `/api`. In the managed Preview, use the Preview window rather than a direct port link. `GET /api/health` and `/docs` provide API readiness and OpenAPI documentation.

If `DATABASE_URL` exists, the backend uses the managed MySQL-compatible database. Otherwise it uses local SQLite (`aiconsult.db`). Schema initialization and demo article seeding are idempotent. Tests force an isolated in-memory SQLite database and never write to the shared managed database.

## Workflows

1. **Knowledge Brain:** `/api/knowledge/query` returns an answer, status, and citations. Demo mode uses persisted sparse TF-IDF vectors and hybrid lexical retrieval; it marks confidence uncalibrated. `/api/ingestion/run?max_pages=10` starts a bounded, polite crawl. Use `/api/ingestion/status` to inspect the latest run and `/api/escalations` to manage human tasks.
2. **Inbox Agent:** browse the 50 sample emails, draft through the typed Task 1 API client, edit/review, and store audit history. “Approve (simulated)” is not a send. The 20-case counter never enables auto-send.
3. **Meeting to Scope:** process one of three role-played transcripts. The follow-up carries an explicit changes log and compares against a human-approved baseline. Effort is illustrative, not a quote; approval is recorded but nothing is sent.

## Configuration and tests

`ANTHROPIC_API_KEY` and `CLAUDE_MODEL` enable optional server-side Claude generation. Do not put credentials in frontend code. Claude/image calls are not needed to run tests. Screenshot vision captions are off by default; setting `ENABLE_IMAGE_CAPTIONS=true` allows at most five eligible images per crawl to be sent to Claude, which may incur provider cost. Schedule daily ingestion externally only after reviewing source policy, rate limits, and operational costs.

```bash
pnpm build
pnpm test
```

Evaluation fixtures are under `data/evals/` (20 per task). Install the optional SDK with `.venv/bin/pip install -e '.[benchmark]'` and run `python scripts/run_model_evaluation.py` to repeat the same-case model comparison. It requires sandbox-compatible `OPENAI_API_KEY` and `OPENAI_API_BASE` environment variables; never commit those values. Results are written to `data/evals/model_comparison.json`. `EVALS.md` describes the rubric and limitations. See `API.md` for the shared API contract, `DESIGN.md` for architecture, `DEMO_SCRIPT.md` for the live presentation flow, and `AI_LOG.md` for this build's AI-assisted workflow.
