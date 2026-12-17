/** Real model call: Claude Sonnet through the Lovable AI Gateway, streamed and assembled into blocks. */
import { streamMessage } from "@lovable.dev/ai-gateway";
import type { ContentBlock, Deps } from "./types";

export const RESEARCH_MODEL = "anthropic/claude-sonnet-5-5";

export const callModel: Deps["callModel"] = async (req, signal) => {
  const stream = await streamMessage(
    {
      model: RESEARCH_MODEL,
      max_tokens: 8000,
      system: req.system,
      tools: req.tools,
      // Blocks are echoed back exactly as the model produced them.
      messages: req.messages as never,
    },
    signal ? { signal } : undefined,
  );

  const blocks: (ContentBlock | undefined)[] = [];
  const partialJson: string[] = [];
  let stopReason: string | null = null;

  for await (const ev of stream) {
    switch (ev.type) {
      case "content_block_start":
        blocks[ev.index] = { ...(ev.content_block as ContentBlock) };
        partialJson[ev.index] = "";
        break;
      case "content_block_delta": {
        const block = blocks[ev.index];
        if (!block) break;
        const d = ev.delta as { type: string; text?: string; partial_json?: string; thinking?: string; signature?: string };
        if (d.type === "text_delta") block["text"] = String(block["text"] ?? "") + (d.text ?? "");
        else if (d.type === "input_json_delta") partialJson[ev.index] += d.partial_json ?? "";
        else if (d.type === "thinking_delta") block["thinking"] = String(block["thinking"] ?? "") + (d.thinking ?? "");
        else if (d.type === "signature_delta") block["signature"] = d.signature ?? "";
        break;
      }
      case "content_block_stop": {
        const block = blocks[ev.index];
        if (block?.type === "tool_use") {
          const raw = partialJson[ev.index];
          block["input"] = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        }
        break;
      }
      case "message_delta":
        stopReason = ev.delta.stop_reason ?? stopReason;
        break;
      default:
        break;
    }
  }
  return { content: blocks.filter((b): b is ContentBlock => b !== undefined), stop_reason: stopReason };
};
