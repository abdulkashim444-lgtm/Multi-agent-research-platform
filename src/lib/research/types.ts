export const AGENTS = ["Planner", "Researcher", "Extractor", "Verifier", "Summarizer"] as const;
export type AgentName = (typeof AGENTS)[number];
export type AgentState = "waiting" | "running" | "done" | "stopped";
export type TaskStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type Verdict = "supported" | "partial" | "unsupported";

export interface AgentMessage {
  /** Seconds since the task started. */
  t: number;
  from: string;
  to: string;
  type: string;
  content: string;
}

export interface Source {
  id: number;
  url: string;
  title: string;
  status: "found" | "read" | "unreadable";
}

export interface Claim {
  id: string;
  question: string;
  text: string;
  source_id: number;
  quote: string;
  quote_found?: boolean;
  verdict?: Verdict;
  reason?: string;
}

export interface Point {
  text: string;
  claim_ids: string[];
  /** Source ids the point rests on, filled in after output verification. */
  refs?: number[];
}

export interface Report {
  title: string;
  summary: Point[];
  sections: { heading: string; points: Point[] }[];
  limitations: string[];
  checks?: { verified_claims: number; total_claims: number; points_removed: number };
}

export interface Plan {
  objective: string;
  questions: string[];
}

export interface TaskSnapshot {
  id: string;
  topic: string;
  status: TaskStatus;
  error: string | null;
  agents: Record<AgentName, AgentState>;
  messages: AgentMessage[];
  sources: Source[];
  claims: Claim[];
  plan: Plan | null;
  report: Report | null;
}

/* ---- model + tool contracts shared by every agent ---- */

export type JsonSchema =
  | { type: "string"; enum?: string[] }
  | { type: "integer" }
  | { type: "array"; items: JsonSchema }
  | { type: "object"; properties: Record<string, JsonSchema>; required: string[] };

export interface ToolDef {
  name: string;
  description: string;
  input_schema: JsonSchema & { type: "object" };
}

export type ContentBlock = { type: string; [key: string]: unknown };
export interface ToolUseBlock extends ContentBlock {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}
export interface ModelMessage {
  role: "user" | "assistant";
  content: string | ContentBlock[];
}
export interface ModelRequest {
  system: string;
  tools: ToolDef[];
  messages: ModelMessage[];
}
export interface ModelResponse {
  content: ContentBlock[];
  stop_reason: string | null;
}

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
}

/** Everything the agents need from the outside world. Injected so tests can script it. */
export interface Deps {
  callModel(req: ModelRequest, signal?: AbortSignal): Promise<ModelResponse>;
  search(query: string, signal?: AbortSignal): Promise<SearchHit[]>;
  readPage(url: string, signal?: AbortSignal): Promise<string>;
}
