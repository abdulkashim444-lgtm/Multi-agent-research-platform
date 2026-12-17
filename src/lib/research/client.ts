import type { TaskSnapshot } from "./types";

/** Starts a research task and yields a fresh snapshot each time an agent changes something. */
export async function* streamResearch(topic: string, signal: AbortSignal): AsyncGenerator<TaskSnapshot> {
  const res = await fetch("/api/research", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic }),
    signal,
  });
  if (!res.ok || !res.body) {
    throw new Error((await res.text().catch(() => "")) || `Research request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const frames = buf.split("\n\n");
    buf = frames.pop() ?? "";
    for (const frame of frames) {
      const line = frame.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      try {
        yield JSON.parse(line.slice(6)) as TaskSnapshot;
      } catch {
        // ignore malformed frames
      }
    }
  }
}

export function reportMarkdown(t: TaskSnapshot): string {
  const r = t.report;
  if (!r) return "";
  const pt = (p: { text: string; refs?: number[] }) => `- ${p.text} ${(p.refs ?? []).map((n) => `[${n}]`).join("")}`;
  return [
    `# ${r.title}`,
    "## Summary",
    ...r.summary.map(pt),
    ...r.sections.flatMap((s) => [`## ${s.heading}`, ...s.points.map(pt)]),
    "## Limitations",
    ...r.limitations.map((x) => `- ${x}`),
    "## Sources",
    ...t.sources.map((s) => `${s.id}. ${s.title} - ${s.url}`),
  ].join("\n");
}
