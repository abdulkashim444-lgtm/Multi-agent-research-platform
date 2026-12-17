/** Real tools the agents call: live web search and page reading. */
import { fetchAndExtractPdf, isPdfUrl } from "@/lib/agents/pdf";
import type { Deps } from "./types";

const PAGE_LIMIT = 9000;

async function tavily<T>(path: string, apiKey: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`https://api.tavily.com/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: apiKey, ...body }),
    ...(signal ? { signal } : {}),
  });
  if (!res.ok) throw new Error(`Web ${path} failed (${res.status})`);
  return (await res.json()) as T;
}

export function createTools(tavilyApiKey: string): Pick<Deps, "search" | "readPage"> {
  return {
    async search(query, signal) {
      if (!query.trim()) throw new Error("Empty search query");
      const data = await tavily<{ results?: { url: string; title?: string; content?: string }[] }>(
        "search",
        tavilyApiKey,
        { query, search_depth: "advanced", max_results: 6 },
        signal,
      );
      return (data.results ?? [])
        .filter((r) => /^https?:\/\//i.test(r.url))
        .map((r) => ({ url: r.url, title: r.title || r.url, snippet: (r.content ?? "").slice(0, 400) }));
    },

    async readPage(url, signal) {
      if (isPdfUrl(url)) {
        const pdf = await fetchAndExtractPdf(url, url);
        if (!pdf) throw new Error("Could not read this PDF");
        return pdf.clean_text.slice(0, PAGE_LIMIT);
      }
      const data = await tavily<{ results?: { raw_content?: string }[] }>("extract", tavilyApiKey, { urls: [url] }, signal);
      const text = (data.results?.[0]?.raw_content ?? "").replace(/\s+/g, " ").trim();
      if (text.length < 200) throw new Error("Page has no readable text");
      return text.slice(0, PAGE_LIMIT);
    },
  };
}
