# AI/tooling log

## Prompts and decisions

The user's instruction was: “bulid the project complate”. The capstone brief supplied with the task defined three connected workflows, synthetic demo data, a shared Knowledge Brain API, tests, and submission documents. The inherited task context also requested continuing from the first failed build and fixing the startup problem rather than claiming checks that had not run.

Useful AI-assisted work included planning the three-service boundary; implementing the API, TypeScript workflow, UI, and fixtures; and debugging the Vite build and managed database connection. The managed database failure was traced to a URL `ssl=true` option being passed as a string to PyMySQL. The code now converts it to verified TLS settings and has a regression test.

One proposed approach was not used: remove Node-specific imports from the Vite config to avoid installing Node types. The config uses `node:url` to resolve aliases, so the project added `@types/node` instead of rewriting working path resolution.

## Actual external model use

The app's optional Anthropic Claude integration was not called, and no Claude key is configured. A separate capstone evaluation script uses the sandbox OpenAI-compatible API to compare two candidates on synthetic cases and one model to judge them. Exact calls, usage, latency, estimated cost, errors, and scores are recorded in `data/evals/model_comparison.json` after the run completes. These models are not wired into the application.

All email examples and meeting transcripts are fictional. No email or client proposal was sent. A demo video has not been recorded. The requested recording must be no longer than 10 minutes and show the student's own face during the first 30 seconds; `DEMO_SCRIPT.md` is a checklist, not a recording.