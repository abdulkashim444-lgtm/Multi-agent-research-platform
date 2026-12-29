# Breifly AI — Multi-Agent Research Platform

A research assistant that answers a topic with a **source-backed, cited report**
instead of a single unverified LLM response. Five separately prompted agents —
**Planner, Researcher, Extractor, Verifier, Summarizer** — each run in their own
model conversation with their own tools and a structured output contract, and an
orchestrator passes work between them. Claims that cannot be verified against the
fetched source text are dropped before the final report is written.

**Live demo:** https://multi-agent-research-platform-ten.vercel.app/

## How the pipeline works

1. **Planner** — breaks the topic into at most 3 research sub-questions
   (`MAX_QUESTIONS` in `src/lib/research/orchestrator.ts`).
2. **Researcher** — for each sub-question, calls a `web_search` tool (Tavily,
   max 3 searches) and submits up to 3 source URLs. Only URLs the search tool
   actually returned are accepted — invented URLs are discarded.
3. **Extractor** — reads each source with a `read_page` tool and submits up to
   6 factual claims per question, each with a `source_id` and a supporting quote.
4. **Verifier** — checks every claim two ways:
   - *Deterministic:* the quote must be at least 20 characters and appear
     verbatim (after Unicode/whitespace/case normalization) on the fetched page
     (`quoteInPage` in `src/lib/research/verify.ts`).
   - *Model-based:* the Verifier agent returns a `supported` / `partial` /
     `unsupported` verdict with a reason for each claim.
   If a sub-question ends up with no supported claims, it is researched once
   more with feedback; if it still has none, the task fails rather than
   fabricating an answer.
5. **Summarizer** — writes the report (title, summary points, sections,
   limitations) citing claim IDs. The Verifier then audits the draft; failing
   points get one rewrite, and points that still fail are **removed** from the
   report.

Every agent finishes by calling a `submit` tool whose input is validated
against a JSON schema (`schemaProblem` in `verify.ts`), so inter-agent handoffs
are structured data, not free text. Agent states (`waiting / running / done /
stopped`), inter-agent messages, and tool-call logs are streamed to the UI over
Server-Sent Events from `src/routes/api/research.ts`, and a running task can be
cancelled.

## Architecture

| Layer | Implementation |
| --- | --- |
| Framework | TanStack Start (React 19, TypeScript) + TanStack Router / React Query, built with Vite |
| UI | Tailwind CSS 4, Radix UI primitives, lucide-react |
| Agents | `src/lib/research/` — `agents.ts` (five agent classes), `orchestrator.ts` (pipeline), `verify.ts` (deterministic checks), `types.ts` (contracts) |
| LLM | Google Gemini (`gemini-3.1-flash-lite`, lite fallback) called directly, with function calling (`src/lib/research/llm.server.ts`, `src/lib/gemini.server.ts`) |
| Search / page reading | Tavily API (`src/lib/research/tools.server.ts`) |
| Auth & storage | Supabase (auth + Postgres). `threads` and `messages` tables with Row Level Security so users only access their own rows (`supabase/migrations/`) |

There is no separate Python/FastAPI backend — the agent pipeline runs in
TanStack Start server routes.

## Run locally

Requirements: Node.js 22+ and accounts/keys for Supabase, Tavily, and
Google Gemini.

```bash
npm install
cp .env.example .env   # then fill in your own values
npm run dev
```

Environment variables (names only — see `.env.example`):

- `SUPABASE_PROJECT_ID`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and their
  `VITE_`-prefixed equivalents for the browser client. The publishable key is
  public by design and protected by Row Level Security.
- `SUPABASE_SERVICE_ROLE_KEY` — server-only. Never commit it or expose it to
  the browser; it bypasses RLS.
- `TAVILY_API_KEY` — server-only, required for web search.
- `GEMINI_API_KEY` — server-only, required for model calls. Without these two
  keys the research endpoint refuses to run.

Apply the SQL in `supabase/migrations/` to your Supabase project to create the
`threads` / `messages` tables and RLS policies.

Other scripts: `npm run build`, `npm run preview`, `npm run lint`,
`npm run format`.

## Tests

Pipeline tests live in `src/lib/research/orchestrator.test.ts` (Vitest, config
in `vitest.config.ts`). They run the real orchestrator and tool loop against a
scripted model — no API key or network needed — and cover: keeping only
verified, cited output; dropping URLs the search tool never returned and claims
whose quote is not on the page; re-researching once when nothing is supported;
cancellation; and the 20+ character verbatim-quote rule.

Run them with:

```bash
npm test
```

## Limitations (honest)

- **Quote verification is verbatim matching, not truth checking.** It proves a
  quote exists on the fetched page; it does not prove the source itself is
  correct, current, or reputable. The Verifier's verdicts are model judgments
  and can be wrong.
- **Hard caps by design:** ≤3 sub-questions, ≤3 searches and ≤3 sources per
  question, ≤6 extracted claims per question, one rewrite pass. Broad topics
  will be under-covered.
- **External dependencies:** the pipeline needs Supabase plus Tavily and
  Gemini keys; there is no offline/local-model mode, and search
  quality is bounded by Tavily's results and what `read_page` can fetch.
- **No accuracy metrics are claimed** — the tests verify pipeline behaviour
  (dropping unverified output), not answer quality against a benchmark.
- Project status: active development / portfolio project, not a hardened
  production service.

## Security note

`.env` is git-ignored and must never be committed; `.env.example` documents the
required variable names with empty values. Only the Supabase publishable key
(public, RLS-protected) is safe to expose to the browser — the service-role,
Tavily, and Gemini keys are server-only secrets.

## Supabase setup (login + history)

Guest answers need only `GEMINI_API_KEY` and `TAVILY_API_KEY`. Login/history
also need a Supabase project:

1. Create a project at supabase.com.
2. In the Supabase dashboard open **SQL Editor**, paste the contents of
   `supabase/migrations/20260724153355_3ebab19a-486f-4395-b3c0-1646754e783b.sql`
   (creates the `threads` and `messages` tables with row-level security) and run it.
3. Set these environment variables in Vercel (Production), then redeploy:
   - `SUPABASE_URL` and `VITE_SUPABASE_URL` — the project URL, e.g.
     `https://your-ref.supabase.co` (not an API key, no `/rest/v1/` suffix)
   - `SUPABASE_PUBLISHABLE_KEY` and `VITE_SUPABASE_PUBLISHABLE_KEY` — the
     publishable key from Settings → API Keys
