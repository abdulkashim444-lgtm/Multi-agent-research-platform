/** The tool-calling loop shared by all agents: run until the model calls `submit`. */
import type { ContentBlock, Deps, ModelMessage, ToolDef, ToolUseBlock } from "./types";
import { schemaProblem } from "./verify";

export type ToolHandler = (args: Record<string, unknown>) => Promise<unknown>;

const MAX_STEPS = 12;

function isToolUse(b: ContentBlock): b is ToolUseBlock {
  return b.type === "tool_use";
}

export async function runLoop<Out>(opts: {
  deps: Deps;
  system: string;
  prompt: string;
  tools: ToolDef[];
  handlers: Record<string, ToolHandler>;
  submit: ToolDef;
  onTool: (name: string, args: Record<string, unknown>) => void;
  signal?: AbortSignal;
}): Promise<Out> {
  const { deps, system, prompt, tools, handlers, submit, onTool, signal } = opts;
  const messages: ModelMessage[] = [{ role: "user", content: prompt }];
  for (let step = 0; step < MAX_STEPS; step++) {
    signal?.throwIfAborted();
    const res = await deps.callModel({ system, tools: [...tools, submit], messages }, signal);
    messages.push({ role: "assistant", content: res.content });
    if (res.stop_reason === "pause_turn") continue;
    if (res.stop_reason === "max_tokens") throw new Error("Agent output was cut off (max_tokens)");

    const results: ContentBlock[] = [];
    for (const block of res.content.filter(isToolUse)) {
      const args = block.input ?? {};
      onTool(block.name, args);
      let out: unknown;
      let isError = false;
      if (block.name === submit.name) {
        const problem = schemaProblem(submit.input_schema, args);
        if (!problem) return args as Out;
        out = `Invalid submission: ${problem}`;
        isError = true;
      } else {
        const handler = handlers[block.name];
        try {
          if (!handler) throw new Error(`Unknown tool ${block.name}`);
          out = await handler(args);
        } catch (e) {
          signal?.throwIfAborted();
          out = `Tool failed: ${e instanceof Error ? e.message : String(e)}`;
          isError = true;
        }
      }
      results.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: typeof out === "string" ? out : JSON.stringify(out),
        is_error: isError,
      });
    }
    messages.push({ role: "user", content: results.length ? results : `Call ${submit.name} now.` });
  }
  throw new Error("Agent exceeded its step limit");
}
