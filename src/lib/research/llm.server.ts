/**
 * Real model call: Google Gemini via its OpenAI-compatible endpoint, with
 * function calling. Converts the agents' content blocks and tool definitions
 * to/from the OpenAI chat format so the orchestrator and agents stay
 * unchanged. Default model is the fast lite model; on a busy / rate-limited
 * response it retries once on the fallback lite model instead of hanging
 * through repeated same-model retries.
 */
import type { ContentBlock, Deps, ModelMessage } from "./types";

export const RESEARCH_MODEL = "gemini-3.1-flash-lite";
const FALLBACK_MODEL = "gemini-3.5-flash-lite";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

type ChatMessage =
  | { role: "system" | "user"; content: string }
  | {
      role: "assistant";
      content: string | null;
      tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
    }
  | { role: "tool"; tool_call_id: string; content: string };

function toChatMessages(system: string, messages: ModelMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [{ role: "system", content: system }];
  for (const msg of messages) {
    if (typeof msg.content === "string") {
      out.push({ role: msg.role, content: msg.content } as ChatMessage);
      continue;
    }
    if (msg.role === "assistant") {
      const text = msg.content
        .filter((b) => b.type === "text")
        .map((b) => String(b["text"] ?? ""))
        .join("");
      const toolCalls = msg.content
        .filter((b) => b.type === "tool_use")
        .map((b) => ({
          id: String(b["id"] ?? ""),
          type: "function" as const,
          function: { name: String(b["name"] ?? ""), arguments: JSON.stringify(b["input"] ?? {}) },
        }));
      out.push({
        role: "assistant",
        content: text || null,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      });
    } else {
      for (const block of msg.content) {
        if (block.type === "tool_result") {
          const inner = block["content"];
          const text =
            typeof inner === "string"
              ? inner
              : Array.isArray(inner)
                ? inner
                    .map((c) =>
                      c && typeof c === "object" && "text" in c
                        ? String((c as { text: unknown }).text)
                        : "",
                    )
                    .join("")
                : JSON.stringify(inner ?? "");
          out.push({ role: "tool", tool_call_id: String(block["tool_use_id"] ?? ""), content: text });
        } else if (block.type === "text") {
          out.push({ role: "user", content: String(block["text"] ?? "") });
        }
      }
    }
  }
  return out;
}

async function callGemini(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ ...body, model }),
    signal,
  });
}

export const callModel: Deps["callModel"] = async (req, signal) => {
  const apiKey = process.env["GEMINI_API_KEY"];
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY");

  const body: Record<string, unknown> = {
    max_tokens: 8000,
    messages: toChatMessages(req.system, req.messages),
    tools: req.tools.map((t) => ({
      type: "function",
      function: { name: t.name, description: t.description, parameters: t.input_schema },
    })),
  };

  let res = await callGemini(apiKey, RESEARCH_MODEL, body, signal);
  if (!res.ok && (res.status === 408 || res.status === 429 || res.status >= 500)) {
    console.warn(
      `Gemini model ${RESEARCH_MODEL} unavailable (${res.status}), falling back to ${FALLBACK_MODEL}`,
    );
    res = await callGemini(apiKey, FALLBACK_MODEL, body, signal);
  }
  if (!res.ok) {
    throw new Error(`Gemini request failed (${res.status}): ${(await res.text()).slice(0, 500)}`);
  }

  const data = (await res.json()) as {
    choices?: {
      message?: {
        content?: string | null;
        tool_calls?: { id: string; function: { name: string; arguments: string } }[];
      };
      finish_reason?: string;
    }[];
  };
  const choice = data.choices?.[0];
  const content: ContentBlock[] = [];
  const text = choice?.message?.content?.trim();
  if (text) content.push({ type: "text", text });
  for (const tc of choice?.message?.tool_calls ?? []) {
    let input: Record<string, unknown> = {};
    try {
      input = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
    } catch {
      input = {};
    }
    content.push({ type: "tool_use", id: tc.id, name: tc.function.name, input });
  }
  return { content, stop_reason: choice?.finish_reason ?? null };
};
