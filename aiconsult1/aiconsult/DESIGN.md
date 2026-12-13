# Design: AI Tech Consultant

## Problem and product boundary

A small software consultancy receives product questions through several channels. Staff must answer quickly without guessing at account-specific settings, promising refunds, or committing to work that has not been scoped. The same product information is often repeated in support replies and in client meetings. That creates a risk of inconsistent advice and hidden project commitments.

AI Tech Consultant brings three tasks into one evidence-oriented prototype. The Knowledge Brain retrieves product material and identifies when it cannot support an answer. The Inbox Agent uses that shared knowledge API when drafting a reply. The Meeting-to-Scope workflow uses the same API to flag product feasibility questions while building a draft scope and comparing changes against a human-approved baseline.

This is a capstone demonstration, not a production support desk. Its email messages, meeting transcripts, and starter knowledge articles are fictional. The project does not send email or client proposals. Effort estimates are planning examples, not commercial quotes.

## Architecture and integration

The frontend is a React and TypeScript single-page dashboard. It contains Overview, Knowledge Brain, Inbox Agent, and Scope Builder areas. The backend is FastAPI. SQLAlchemy stores articles, chunks, escalations, audit events, and scope revisions. The database uses SQLite for local operation and the configured MySQL-compatible database when `DATABASE_URL` is supplied.

```mermaid
flowchart LR
  UI[React dashboard] -->|Knowledge queries| KB[FastAPI Knowledge Brain API]
  Inbox[TypeScript Inbox Agent] -->|POST /api/knowledge/query| KB
  Scope[Python Meeting-to-Scope] -->|HTTP POST /api/knowledge/query| KB
  UI -->|review, scope, escalation routes| API[FastAPI workflow routes]
  KB --> Store[(SQLAlchemy database)]
  API --> Store
  Crawl[Manual bounded sitemap crawl] --> KB
  KB -->|citations, uncertainty, escalation| UI
  API -->|audit records and revisions| UI
```

The API is the shared boundary. The inbox calls it through a TypeScript client with a 15-second timeout. The scope workflow calls the same documented HTTP endpoint using `httpx` with a 12-second timeout. It asks for retrieval-only behavior so feasibility notes remain tied to indexed evidence. If the service is unavailable, scope marks feasibility as requiring expert review rather than treating a missing result as proof that a feature does not exist.

All API responses include an `X-Request-ID` header. The health endpoint verifies database connectivity. The OpenAPI specification and interactive docs are available at `/openapi.json` and `/docs`. `API.md` records request fields, response shapes, timeouts, and known errors.

## Knowledge ingestion and retrieval

The crawler reads the Brilliant Directories Solution Center sitemap and accepts only HTTPS URLs on its allowlisted host. It deduplicates sitemap locations, applies a configurable page cap and request delay, retries selected transient errors with backoff, and commits each successfully processed page. A changed content hash replaces that article's chunks. Removed source articles are deactivated only after a complete crawl with no page failures.

Article parsing keeps the title, headings, paragraphs, list items, table rows, and image references. Image alt text and nearby text are retained as context. Optional Claude image captioning is disabled by default and limited to five eligible images per crawl. The seed articles are marked synthetic so demo answers cannot be mistaken for official product policy.

Chunking follows headings, with a character cap for long sections. Each chunk stores article linkage, section, image context, and a stable identifier derived from the article content. Retrieval blends sparse TF-IDF-style token vectors with lexical overlap. It is lightweight and local. It is not a trained embedding model or a separate vector database.

The answer route either returns a deterministic extract from retrieved material or, when an Anthropic key is configured, can ask Claude to answer from supplied passages. Both modes return citations and an explicit `needs_human` state. Confidence is left uncalibrated rather than presented as a meaningful probability. When evidence is too weak, the service abstains. An expert can resolve an escalation, and the response is stored as reviewed knowledge with a case-specificity note.

## Inbox workflow

The TypeScript workflow classifies each email into one of seven categories and estimates risk. It calls the Knowledge Brain API for product evidence. The response includes a summary, suggested reply, evidence, risk, approval requirement, and next action. Missing evidence, a timeout, or an API failure produces a specialist handoff instead of a speculative reply.

A reviewer sees the original message, category, supporting sources, draft, and controls to edit, approve in the demo, reject, or request help. The review endpoint records a simulated decision; it does not send anything. The consecutive unchanged-draft counter is scoped by category and requires exact normalized text matches. Editing or rejection resets the counter. Reaching 20 only marks a case eligible for a controlled trial. Automatic sending remains off and is not implemented.

## Meeting-to-Scope workflow

The demo contains three role-played transcripts. The linked follow-up includes an added request, a removed feature, and a changed target date. The workflow preserves the transcript text and extracts candidate requirements with source-line references. Unconfirmed language is marked for review. Each requirement is queried against the Knowledge Brain API. The response distinguishes documented evidence from questions requiring human verification.

The scope draft includes requirements, an estimate range per item, totals, a change report, and open questions. Estimates use a simple word-based complexity heuristic, so they are illustrative and have low or medium confidence only. The app records revisions in order. A follow-up compares against the latest approved baseline, not merely the latest draft. Approval records the reviewer and revision. There is no proposal delivery route.

## Model and implementation choices

The app uses deterministic sparse retrieval by default because it runs without an external model key and can abstain visibly. This also makes the local test suite reproducible. An optional Claude call is a separate answer-generation path, not a requirement for starting the service. No Anthropic request was made for this build.

The capstone benchmark script compares two currently listed candidates on the same 60 synthetic cases: GPT-6 Luna and Gemini 3.8 Flash. It records model latency and token usage. A separate GPT-6.1 Sol rubric judge scores anonymous candidate responses from 0 to 4. These benchmark models are not wired into the app. The model comparison is a bounded experiment on fictional inputs, not evidence of production performance. `EVALS.md` gives the measured results and describes the judge's limits.

The chosen stack keeps the demo runnable with one root command, `pnpm dev`. Vite serves the dashboard and proxies `/api` to FastAPI. Local startup uses the Python virtual environment and pnpm package scripts. The managed preview command has the same startup behavior.

## Deliberate omissions

Automatic sending was excluded because the brief requires review and a safe unchanged-draft rule, while the project has no verified mailbox integration or delivery safeguards. A daily crawler schedule was not enabled because source terms, operational ownership, and run frequency need review. Authentication and role enforcement were not added to the capstone routes because the prototype has no configured identity provider. Those routes must not be exposed publicly without access controls.

A production vector database was not added. The demo has a small synthetic corpus and does not need a separately managed index. A pricing calculator was also omitted because the project has no approved currency, rate, tax, or commercial rules. The proposal remains a draft with effort ranges and explicit assumptions.

## Failure handling and remaining work

The API returns validation errors for malformed inputs, a database-unavailable status when health checks fail, and a request ID for diagnostics. The inbox client fails closed on non-success responses or malformed knowledge data. Scope continues with an explicit unavailable status when knowledge cannot be reached. A crawler failure is reported per URL and does not mark a partial crawl complete.

The demo does not yet provide authentication, production migrations, operational monitoring, or a configured daily schedule. The crawler commits each article but does not persist a sitemap cursor for resuming from an exact position; later bounded runs revisit pages from the start. Source change detection is based on page content hashes, and changed-image interpretation is not automated unless optional captioning is enabled. The requirements extractor and estimate heuristic are intentionally simple and need human validation.

Before production use, the project needs a vetted client knowledge base, access control, durable migration history, data-retention rules, monitored retries, and an approved support escalation process. It also needs human-reviewed estimates and an externally verified model evaluation before any model is selected for customer-facing work.