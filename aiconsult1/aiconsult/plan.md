# AI Tech Consultant — implementation plan

## Product and requirements

Build one independently runnable capstone repository with three connected tasks. Task 1 is the shared Python Knowledge Brain: a polite, resumable sitemap crawler; normalized articles and image context; chunking and hybrid retrieval; grounded answers with citations and abstention; escalation to a reviewed human answer; daily incremental updates and removals; and a documented API. Tasks 2 and 3 must use that API, not duplicate its retrieval implementation. Task 2 is a TypeScript Inbox Agent: at least 50 realistic synthetic emails, typed classification/drafting, evidence citations, human review/edit/reject, feedback history and an auditable 20-consecutive-unchanged-drafts eligibility counter with risk-based exclusions and a kill switch. Task 3 is a Python meeting-to-scope workflow: at least three role-played transcripts including a follow-up, source-linked structured requirements, Knowledge Brain feasibility checks, three-point estimates, scope/proposal drafts, approved-baseline change comparison, and human approval. The repository includes at least 20 evaluation cases per task, tests, a one-command local run, and README/DESIGN/EVALS/AI_LOG documentation.

## Implementation approach

Use a single Vite + React + TypeScript frontend, with a Python FastAPI backend. The web preview listens on port 3000; Vite proxies `/api` to FastAPI on port 8000. A root `pnpm dev` runs both together. Task 2's actual orchestration (typed input/output, classification, Knowledge Brain API client, drafting, and feedback/autonomy rules) lives in `task2-inbox/src` TypeScript and is imported by the frontend; the backend persists audit/review records and safely brokers optional model calls. Tasks 1 and 3 live in Python under `api/app`. A single SQLAlchemy repository uses the managed MySQL database when `DATABASE_URL` is present and SQLite for standalone local/demo mode and tests. Database migrations/seed are versioned and idempotent.

Knowledge ingestion stores stable article IDs, normalized text, image URL/alt/context metadata, content hashes, crawl status and chunk records. Retrieval combines keyword BM25-style scoring and persisted TF-IDF vectors; it does not claim a trained embedding model or external vector database. An optional Claude provider is configured server-side through `ANTHROPIC_API_KEY` and `CLAUDE_MODEL`; absent credentials, deterministic demo behavior is clearly labeled and remains useful for end-to-end review. No credentials are shipped to the browser. The crawler defaults to a small bounded batch, respects delays/retries/checkpoints, exposes job status, and can be run manually or by an external daily scheduler. It does not scrape the entire public site on application startup.

Synthetic data (50 emails, 3 transcripts, and 20 evaluation examples per task) is clearly labeled as authored demo data. The app presents Knowledge Chat, Inbox Review, and Scope Builder in one responsive operational dashboard with citations, visible uncertainty, approval gates, and failure states. `EVALS.md` will report actual local tests and mark external Claude quality/cost/model comparisons pending until a real, authorized benchmark is run; no metrics will be fabricated. A sample `.env.example` documents optional credentials and settings.

## Project structure

- `frontend/`: Vite/React dashboard and shared API presentation.
- `task2-inbox/src/`: TypeScript email domain types, Knowledge Brain client, classification/drafting workflow, feedback and autonomy policy.
- `api/app/`: FastAPI entrypoint, SQLAlchemy models/repository, Pydantic contracts, Knowledge Brain ingestion/retrieval/answering/escalation, Task 3 transcript/scope/estimate/proposal services, and optional Claude provider.
- `api/migrations/`: versioned schema changes.
- `data/`: seeded help-center examples, 50 emails, three transcripts, and task evaluation sets.
- `tests/`: Python API/domain tests and TypeScript checks/tests.
- Root `README.md`, `DESIGN.md`, `EVALS.md`, `AI_LOG.md`, `TODO.md`, and this plan.

## Design

Three directions considered: (A) **Editorial operations console** — a quiet technical dashboard with ink/navy, warm paper, and electric mint accents (probability 0.04); (B) **Playful AI neon lab** — dark surfaces, violet glow, animated gradients (probability 0.03); (C) **Enterprise admin template** — blue-gray cards and standard centered grids (probability 0.02). Choose A.

- **Design movement:** Swiss editorial information design translated into a calm operations console.
- **Core principles:** evidence before confidence; next action always visible; human approval is a first-class state; concise dense information without visual noise.
- **Color philosophy:** deep ink establishes trust; warm off-white keeps long text comfortable; mint marks verified/active states; amber and muted red distinguish uncertainty and risk without alarmist decoration.
- **Layout paradigm:** a persistent narrow navigation rail and broad, asymmetric workbench; a context/evidence column accompanies each main workflow instead of a generic centered card grid.
- **Signature elements:** source chips that reveal article context; a slim confidence/approval rail; numbered requirement and change markers.
- **Interaction philosophy:** reversible, explicit actions; no sending or client-facing approval by default; failure and missing evidence states remain visible.
- **Animation:** restrained 140–180 ms transitions for selection and disclosure only; no ambient motion or animated loading loops beyond a subtle progress indicator.
- **Typography system:** system sans for UI with a sturdy display serif for large editorial headings; monospaced compact metadata for IDs, counts, and statuses.
- **Brand essence:** a reviewable AI operations partner for small software teams; precise, calm, accountable.
- **Brand voice:** direct and evidence-aware; headlines say what needs attention. Examples: “Answers grounded in your product knowledge.” “Needs review before this reaches a customer.”
- **Wordmark & logo:** a custom three-node “A” mark in a square, representing knowledge shared across inbox and project scope; wordmark set in a restrained display face.
- **Signature brand color:** mint teal `#4FE1C1`.

## Dependencies and material constraints

- Python 3.11+, FastAPI, Uvicorn, SQLAlchemy, PyMySQL, Pydantic, BeautifulSoup, and pytest.
- Node.js/pnpm, React, Vite, TypeScript, and concurrently.
- No paid API request is required to install, test, or demonstrate the app. Claude requests occur only when the operator explicitly configures the server key and invokes generation; Claude is the primary optional production provider. Without that key, demo mode uses deterministic, disclosed behavior.
- Managed MySQL development and published environments share data. Migrations and seeds must be idempotent and non-destructive. SQLite is the portable fallback for personal evaluation.
- Daily scheduling is exposed as an idempotent API/CLI job; an unattended production scheduler is not activated in this build.
- Human approval remains mandatory for refunds, commercial promises, high-risk email, and every client-facing scope/proposal. The 20-case threshold only marks low-risk email categories eligible for a controlled trial; it never auto-sends by default.
