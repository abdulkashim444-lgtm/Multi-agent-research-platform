/** Task state, inter-agent messages and the pipeline that coordinates the agents. */
import { Extractor, Planner, Researcher, Summarizer, Verifier } from "./agents";
import {
  AGENTS,
  type AgentMessage,
  type AgentName,
  type AgentState,
  type Claim,
  type Deps,
  type Plan,
  type Point,
  type Report,
  type Source,
  type TaskSnapshot,
  type TaskStatus,
} from "./types";

export const MAX_QUESTIONS = 3;

export class Task {
  readonly id = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  readonly created = Date.now();
  status: TaskStatus = "queued";
  error: string | null = null;
  report: Report | null = null;
  plan: Plan | null = null;
  agents = Object.fromEntries(AGENTS.map((a) => [a, "waiting"])) as Record<AgentName, AgentState>;
  messages: AgentMessage[] = [];
  sources: Source[] = [];
  claims: Claim[] = [];
  /** Fetched page text by source id. Never sent to the browser. */
  pages = new Map<number, string>();

  constructor(
    readonly topic: string,
    readonly signal?: AbortSignal,
    private onChange: () => void = () => {},
  ) {}

  touch() {
    this.onChange();
  }

  setStatus(agent: AgentName, status: AgentState) {
    this.agents[agent] = status;
    this.touch();
  }

  setSourceStatus(id: number, status: Source["status"]) {
    const src = this.sources.find((s) => s.id === id);
    if (src) src.status = status;
    this.touch();
  }

  /** Records a handoff between two agents (or an agent and the orchestrator). */
  send(from: string, to: string, type: string, content: string) {
    this.messages.push({ t: Math.round((Date.now() - this.created) / 100) / 10, from, to, type, content });
    this.touch();
  }

  log(agent: AgentName, text: string) {
    this.send(agent, "Orchestrator", "activity", text);
  }

  addSources(found: { url: string; title: string }[]): Source[] {
    const out = found.map(({ url, title }) => {
      let src = this.sources.find((s) => s.url === url);
      if (!src) {
        src = { id: this.sources.length + 1, url, title, status: "found" };
        this.sources.push(src);
      }
      return src;
    });
    this.touch();
    return out;
  }

  snapshot(): TaskSnapshot {
    const { id, topic, status, error, agents, messages, sources, claims, plan, report } = this;
    return { id, topic, status, error, agents, messages, sources, claims, plan, report };
  }
}

/** Researcher -> Extractor -> Verifier for one sub-question. Returns the supported claims. */
async function investigate(task: Task, deps: Deps, question: string, feedback = ""): Promise<Claim[]> {
  task.send("Orchestrator", "Researcher", "assignment", question);
  const sources = task.addSources(await new Researcher(task, deps).research(question, feedback));
  if (sources.length === 0) return [];
  task.send("Researcher", "Extractor", "sources", `Source ids [${sources.map((s) => s.id).join(", ")}] for: ${question}`);
  const raw = await new Extractor(task, deps).extract(question, sources);
  const claims: Claim[] = raw.map((c) => {
    const claim: Claim = { ...c, id: `C${task.claims.length + 1}`, question };
    task.claims.push(claim);
    return claim;
  });
  task.send("Extractor", "Verifier", "claims", `${claims.length} claims to verify`);
  await new Verifier(task, deps).check(claims);
  const good = claims.filter((c) => c.verdict === "supported");
  task.send("Verifier", "Orchestrator", "verdicts", `${good.length}/${claims.length} supported for: ${question}`);
  return good;
}

const allPoints = (r: Report): Point[] => [...r.summary, ...r.sections.flatMap((s) => s.points)];

/** Summarizer <-> Verifier: draft, audit, one rewrite, then failing points are removed. */
async function writeReport(task: Task, deps: Deps, objective: string, verified: Claim[]): Promise<Report> {
  const byId = new Map(verified.map((c) => [c.id, c]));
  const payload: Record<string, unknown> = {
    topic: task.topic,
    objective,
    verified_claims: verified.map(({ id, text, question }) => ({ id, text, question })),
  };
  let report!: Report;
  let points: Point[] = [];
  let bad = new Map<number, string>();
  for (const attempt of [1, 2]) {
    report = await new Summarizer(task, deps).write(payload);
    task.send("Summarizer", "Verifier", "draft", `Draft ${attempt} ready for audit`);
    points = allPoints(report);
    // Rule check first: every point must cite at least one verified claim and nothing else.
    bad = new Map();
    points.forEach((p, i) => {
      if (p.claim_ids.length === 0 || !p.claim_ids.every((c) => byId.has(c))) {
        bad.set(i, "Missing or unverified citation");
      }
    });
    const failed = await new Verifier(task, deps).audit(
      points.map((p, index) => ({
        index,
        text: p.text,
        claims: p.claim_ids.flatMap((c) => byId.get(c)?.text ?? []),
      })),
    );
    for (const f of failed) bad.set(f.index, f.reason);
    if (bad.size === 0) break;
    task.send("Verifier", "Summarizer", "revision_request", `${bad.size} points failed the audit`);
    payload["fix"] = [...bad].flatMap(([i, problem]) => {
      const p = points[i];
      return p ? [{ point: p.text, problem }] : [];
    });
  }
  const removed = new Set([...bad.keys()].flatMap((i) => points[i] ?? []));
  const keep = (ps: Point[]) => ps.filter((p) => !removed.has(p));
  report.summary = keep(report.summary);
  report.sections = report.sections.map((s) => ({ ...s, points: keep(s.points) })).filter((s) => s.points.length > 0);
  if (report.summary.length === 0 && report.sections.length === 0) {
    throw new Error("No report point passed output verification");
  }
  for (const p of allPoints(report)) {
    p.refs = [...new Set(p.claim_ids.flatMap((c) => byId.get(c)?.source_id ?? []))].sort((a, b) => a - b);
  }
  report.checks = {
    verified_claims: verified.length,
    total_claims: task.claims.length,
    points_removed: removed.size,
  };
  return report;
}

export async function runTask(task: Task, deps: Deps): Promise<void> {
  try {
    task.status = "running";
    task.touch();
    const plan = await new Planner(task, deps).plan(task.topic);
    plan.questions = plan.questions.slice(0, MAX_QUESTIONS);
    task.plan = plan;
    task.send("Planner", "Orchestrator", "plan", plan.questions.join(" | "));
    const verified: Claim[] = [];
    // Sequential on purpose: predictable rate limits and source numbering.
    for (const q of plan.questions) {
      let good = await investigate(task, deps, q);
      if (good.length === 0) {
        task.send("Verifier", "Researcher", "revision_request", `No supported claims; search again: ${q}`);
        good = await investigate(task, deps, q, "Previous sources failed verification. Use different ones.");
      }
      verified.push(...good);
    }
    if (verified.length === 0) throw new Error("No claims passed verification, so no report was written");
    task.report = await writeReport(task, deps, plan.objective, verified);
    task.status = "completed";
  } catch (e) {
    if (task.signal?.aborted) {
      task.status = "cancelled";
    } else {
      task.status = "failed";
      task.error = e instanceof Error ? e.message : String(e);
    }
  } finally {
    for (const name of AGENTS) {
      if (task.agents[name] === "running") task.agents[name] = "stopped";
    }
    task.touch();
  }
}
