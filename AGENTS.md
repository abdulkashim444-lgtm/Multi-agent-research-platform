<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Architecture rules

- Deep research lives in `src/lib/research`: each agent is its own class in `agents.ts` with its own prompt, tools and output schema, and `orchestrator.ts` only passes structured data between them. Why: agents must stay genuinely separate, never one combined model response.
- `orchestrator.ts`, `agents.ts`, `llm.ts` and `verify.ts` take the model call, web search and page reader as injected `Deps`; real implementations sit in `*.server.ts` and are wired in `src/routes/api/research.ts`. Why: `orchestrator.test.ts` runs the real pipeline with a scripted model, no key or network.
- New AI model calls use `@lovable.dev/ai-gateway` (regenerate types with `bunx ai-gateway generate --model <slug>` when adding a model). Why: typed per-model contracts and no key handling.
- A research task streams full task snapshots over SSE from `/api/research`; nothing is held in server memory between requests. Why: the server runtime keeps no state across requests.
