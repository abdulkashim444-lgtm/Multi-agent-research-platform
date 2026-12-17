/** Runs the real orchestrator and tool loop with a scripted model (no key or network). */
import { describe, expect, it } from "vitest";
import { runTask, Task } from "./orchestrator";
import type { ContentBlock, Deps, ModelRequest } from "./types";
import { quoteInPage } from "./verify";

const PAGE = "Solar capacity grew strongly last year according to the agency.";
let n = 0;
const use = (name: string, input: Record<string, unknown>): ContentBlock => ({
  type: "tool_use",
  id: `t${n++}`,
  name,
  input,
});

function scriptedModel(req: ModelRequest): ContentBlock[] {
  const { system, messages } = req;
  const turns = messages.length;
  if (system.includes("research planner")) return [use("submit", { objective: "o", questions: ["q1"] })];
  if (system.includes("web researcher")) {
    return turns === 1
      ? [use("web_search", { query: "solar growth" })]
      : [use("submit", { urls: ["https://example.org/a", "https://invented.example"] })];
  }
  if (system.includes("extract information")) {
    return turns === 1
      ? [use("read_page", { source_id: 1 })]
      : [
          use("submit", {
            claims: [
              { text: "Solar grew", source_id: 1, quote: "Solar capacity grew strongly last year" },
              { text: "Fake", source_id: 1, quote: "this sentence is not on the page" },
            ],
          }),
        ];
  }
  if (system.includes("fact checker")) {
    return [use("submit", { verdicts: [{ id: "C1", verdict: "supported", reason: "ok" }] })];
  }
  if (system.includes("audit a draft")) return [use("submit", { failed: [] })];
  return [
    use("submit", {
      title: "T",
      limitations: [],
      sections: [],
      summary: [
        { text: "Solar grew", claim_ids: ["C1"] },
        { text: "Bad", claim_ids: ["C2"] },
      ],
    }),
  ];
}

const deps: Deps = {
  callModel: async (req) => ({ content: scriptedModel(req), stop_reason: "tool_use" }),
  search: async () => [{ url: "https://example.org/a", title: "A", snippet: "" }],
  readPage: async () => PAGE,
};

describe("research pipeline", () => {
  it("runs every agent and keeps only verified, cited output", async () => {
    const task = new Task("solar growth");
    await runTask(task, deps);
    expect(task.error).toBeNull();
    expect(task.status).toBe("completed");
    // A URL the search tool never returned is dropped.
    expect(task.sources.map((s) => s.url)).toEqual(["https://example.org/a"]);
    // A claim whose quote is not on the page is unsupported without asking the model.
    expect(task.claims.map((c) => c.verdict)).toEqual(["supported", "unsupported"]);
    // A report point citing an unverified claim is removed after one rewrite request.
    expect(task.report?.summary.map((p) => p.text)).toEqual(["Solar grew"]);
    expect(task.report?.summary[0]?.refs).toEqual([1]);
    expect(task.report?.checks).toEqual({ verified_claims: 1, total_claims: 2, points_removed: 1 });
    expect(task.messages.some((m) => m.type === "revision_request")).toBe(true);
    expect(Object.values(task.agents).every((s) => s === "done")).toBe(true);
  });

  it("researches a question again once when nothing is supported, then fails", async () => {
    const task = new Task("solar growth");
    await runTask(task, { ...deps, readPage: async () => "An unrelated page with other text entirely." });
    expect(task.status).toBe("failed");
    expect(task.messages.filter((m) => m.type === "assignment")).toHaveLength(2);
    expect(task.report).toBeNull();
  });

  it("marks the task cancelled when stopped", async () => {
    const stop = new AbortController();
    const task = new Task("solar growth", stop.signal);
    await runTask(task, {
      ...deps,
      search: async () => {
        stop.abort();
        return [];
      },
    });
    expect(task.status).toBe("cancelled");
    expect(task.agents.Researcher).toBe("stopped");
  });

  it("requires quotes of 20+ characters that appear on the page", () => {
    expect(quoteInPage("Solar capacity grew strongly", PAGE)).toBe(true);
    expect(quoteInPage("solar   capacity GREW strongly", PAGE)).toBe(true);
    expect(quoteInPage("Solar capacity grew", PAGE)).toBe(false);
    expect(quoteInPage("Wind capacity grew strongly last year", PAGE)).toBe(false);
  });
});
