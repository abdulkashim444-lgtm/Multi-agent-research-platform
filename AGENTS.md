## Architecture rules

- Deep research lives in `src/lib/research`: each agent is its own class in `agents.ts` with its own prompt, tools and output schema, and `orchestrator.ts` only passes structured data between them. Why: agents must stay genuinely separate, never one combined model response.
- `orchestrator.ts`, `agents.ts`, `llm.ts` and `verify.ts` take the model call, web search and page reader as injected `Deps`; real implementations sit in `*.server.ts` and are wired in `src/routes/api/research.ts`. Why: `orchestrator.test.ts` runs the real pipeline with a scripted model, no key or network.
- AI model calls go directly to Google Gemini (`GEMINI_API_KEY`, default `gemini-3.1-flash-lite` with lite fallback) via `src/lib/gemini.server.ts`. Why: no third-party gateway; the key stays server-only.
- A research task streams full task snapshots over SSE from `/api/research`; nothing is held in server memory between requests. Why: the server runtime keeps no state across requests.
