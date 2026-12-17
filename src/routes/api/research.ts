import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { runTask, Task } from "@/lib/research/orchestrator";

const bodySchema = z.object({ topic: z.string().trim().min(5).max(300) });

/** Starts one research task and streams a task snapshot after every agent step. */
export const Route = createFileRoute("/api/research")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const tavilyKey = process.env["TAVILY_API_KEY"];
        if (!tavilyKey || !process.env["LOVABLE_API_KEY"]) {
          return new Response("Research is not configured", { status: 503 });
        }
        const parsed = bodySchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) {
          return new Response("Topic must be 5 to 300 characters", { status: 400 });
        }

        const [{ callModel }, { createTools }] = await Promise.all([
          import("@/lib/research/llm.server"),
          import("@/lib/research/tools.server"),
        ]);
        const deps = { callModel, ...createTools(tavilyKey) };

        const stop = new AbortController();
        request.signal.addEventListener("abort", () => stop.abort());
        const encoder = new TextEncoder();

        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const write = (text: string) => {
              try {
                controller.enqueue(encoder.encode(text));
              } catch {
                stop.abort(); // the browser went away
              }
            };
            let queued = false;
            const task: Task = new Task(parsed.data.topic, stop.signal, () => {
              if (queued) return;
              queued = true;
              queueMicrotask(() => {
                queued = false;
                write(`data: ${JSON.stringify(task.snapshot())}\n\n`);
              });
            });
            // Keeps the connection open while an agent is waiting on a long model call.
            const ping = setInterval(() => write(": ping\n\n"), 15000);
            try {
              await runTask(task, deps);
              write(`data: ${JSON.stringify(task.snapshot())}\n\n`);
            } finally {
              clearInterval(ping);
              try {
                controller.close();
              } catch {
                // already closed
              }
            }
          },
          cancel() {
            stop.abort();
          },
        });

        return new Response(stream, {
          headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" },
        });
      },
    },
  },
});
