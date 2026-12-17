import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ClipboardList,
  Download,
  FileSearch,
  Globe,
  Loader2,
  PenLine,
  ShieldCheck,
  Square,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { reportMarkdown, streamResearch } from "@/lib/research/client";
import { AGENTS, type AgentName, type AgentState, type Point, type TaskSnapshot } from "@/lib/research/types";

export const Route = createFileRoute("/research")({
  head: () => ({
    meta: [
      { title: "Deep research — Breifly AI" },
      {
        name: "description",
        content:
          "Five AI agents plan, search, extract, fact-check and write a verified research report with source references.",
      },
      { property: "og:title", content: "Deep research — Breifly AI" },
      {
        property: "og:description",
        content:
          "Five AI agents plan, search, extract, fact-check and write a verified research report with source references.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResearchPage,
});

const AGENT_INFO: Record<AgentName, { job: string; Icon: typeof Globe }> = {
  Planner: { job: "Splits the topic into questions", Icon: ClipboardList },
  Researcher: { job: "Searches the live web", Icon: Globe },
  Extractor: { job: "Reads pages, pulls quoted claims", Icon: FileSearch },
  Verifier: { job: "Fact-checks claims and the draft", Icon: ShieldCheck },
  Summarizer: { job: "Writes the cited report", Icon: PenLine },
};

const STATE_LABEL: Record<AgentState, string> = {
  waiting: "Waiting",
  running: "Working",
  done: "Done",
  stopped: "Stopped",
};

const EXAMPLES = [
  "How effective are heat pumps in cold climates?",
  "What is the current evidence on four-day work weeks?",
  "How do solid-state batteries compare with lithium-ion?",
];

function ResearchPage() {
  const [topic, setTopic] = useState("");
  const [task, setTask] = useState<TaskSnapshot | null>(null);
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = topic.trim();
    if (running) return;
    if (t.length < 5) {
      toast.error("Enter a research topic of at least 5 characters");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setTask(null);
    try {
      for await (const snap of streamResearch(t, controller.signal)) setTask(snap);
    } catch (err) {
      if (controller.signal.aborted) {
        setTask((prev) => (prev ? { ...prev, status: "cancelled" } : prev));
      } else {
        toast.error(err instanceof Error ? err.message : "Something went wrong");
        setTask((prev) => (prev && prev.status === "running" ? { ...prev, status: "failed", error: "Connection lost" } : prev));
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  };

  const cancel = () => abortRef.current?.abort();

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between px-6 py-4 border-b sticky top-0 bg-background/80 backdrop-blur z-10">
        <Link to="/" className="flex items-center gap-2">
          <img src="/favicon.png" alt="Breifly AI" width={28} height={28} className="w-7 h-7 rounded-lg" />
          <span className="font-serif text-lg">Breifly AI</span>
          <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-accent/60 text-muted-foreground">Deep research</span>
        </Link>
        <Link
          to="/"
          className="text-sm px-3 py-1.5 rounded-md border border-border hover:border-primary/50 hover:bg-accent/40 transition-colors"
        >
          Quick answers
        </Link>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-10 space-y-10">
        <section>
          <h1 className="font-serif text-4xl leading-tight tracking-tight">Research desk</h1>
          <p className="mt-2 text-muted-foreground">
            Five separate AI agents plan, search, extract, fact-check and write. Only claims that pass verification reach the report.
          </p>
          <form onSubmit={start} className="mt-6 flex flex-col sm:flex-row gap-2">
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              maxLength={300}
              placeholder="Enter a research topic"
              aria-label="Research topic"
              className="flex-1 rounded-xl border border-input bg-card px-4 py-3 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/40"
            />
            {running ? (
              <Button type="button" variant="outline" onClick={cancel} className="h-auto py-3 gap-2">
                <Square size={14} fill="currentColor" /> Cancel task
              </Button>
            ) : (
              <Button type="submit" className="h-auto py-3 gap-2">
                Start research <ArrowRight size={16} />
              </Button>
            )}
          </form>
          {!task && !running && (
            <div className="mt-4 flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setTopic(ex)}
                  className="text-xs px-3 py-1.5 rounded-full border border-border bg-card hover:border-primary/50 hover:bg-accent/40 text-muted-foreground hover:text-foreground transition-colors"
                >
                  {ex}
                </button>
              ))}
            </div>
          )}
        </section>

        {(task || running) && (
          <>
            <section aria-label="Agents">
              <div className="flex items-baseline justify-between mb-3">
                <h2 className="font-serif text-xl">Agents</h2>
                <p role="status" className="text-sm text-muted-foreground">
                  {task ? `Task ${task.status}${task.error ? `: ${task.error}` : ""}` : "Starting…"}
                </p>
              </div>
              <div className="grid gap-2 grid-cols-2 md:grid-cols-5">
                {AGENTS.map((name) => (
                  <AgentCard key={name} name={name} state={task?.agents[name] ?? "waiting"} />
                ))}
              </div>
            </section>

            {task?.report && <ReportView task={task} />}

            {task?.plan && (
              <section>
                <h2 className="font-serif text-xl mb-3">Research plan</h2>
                <p className="text-sm text-muted-foreground mb-2">{task.plan.objective}</p>
                <ol className="space-y-2">
                  {task.plan.questions.map((q, i) => (
                    <li key={q} className="rounded-lg border bg-card px-4 py-2.5 text-sm">
                      <span className="text-muted-foreground mr-2">{i + 1}.</span>
                      {q}
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {task && task.messages.length > 0 && <MessageLog task={task} />}

            {task && task.claims.length > 0 && (
              <section>
                <h2 className="font-serif text-xl mb-3">Findings</h2>
                <div className="space-y-2">
                  {task.claims.map((c) => (
                    <div key={c.id} className="rounded-lg border bg-card px-4 py-3">
                      <div className="flex items-start gap-3">
                        <VerdictBadge verdict={c.verdict} />
                        <div className="min-w-0">
                          <p className="text-sm">{c.text}</p>
                          <p className="mt-1 text-xs text-muted-foreground italic break-words">“{c.quote}”</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {c.id} · source [{c.source_id}]
                            {c.reason ? ` · ${c.reason}` : ""}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {task && task.sources.length > 0 && (
              <section>
                <h2 className="font-serif text-xl mb-3">Sources</h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  {task.sources.map((s) => (
                    <a
                      key={s.id}
                      id={`source-${s.id}`}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg border bg-card p-3 hover:border-primary/50 transition-colors scroll-mt-24"
                    >
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span className="citation-badge">{s.id}</span>
                        <span className="truncate">{hostOf(s.url)}</span>
                        <span className="ml-auto shrink-0">{s.status}</span>
                      </div>
                      <div className="text-sm mt-1.5 line-clamp-2 leading-snug">{s.title}</div>
                    </a>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function AgentCard({ name, state }: { name: AgentName; state: AgentState }) {
  const { job, Icon } = AGENT_INFO[name];
  const active = state === "running";
  return (
    <div
      className={
        "rounded-xl border bg-card p-3 transition-colors " +
        (active ? "border-primary ring-1 ring-primary/40" : state === "waiting" ? "opacity-60" : "")
      }
    >
      <div className="flex items-center gap-2">
        <Icon size={16} className={active ? "text-primary" : "text-muted-foreground"} />
        <span className="text-sm font-medium">{name}</span>
        <span className="ml-auto">
          {active ? (
            <Loader2 size={14} className="animate-spin text-primary" />
          ) : state === "done" ? (
            <Check size={14} className="text-primary" />
          ) : null}
        </span>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground leading-snug">{job}</p>
      <p className="mt-2 text-xs">{STATE_LABEL[state]}</p>
    </div>
  );
}

function VerdictBadge({ verdict }: { verdict: string | undefined }) {
  const label = verdict ?? "pending";
  const tone =
    verdict === "supported"
      ? "border-primary/50 text-primary bg-primary/10"
      : verdict === "unsupported"
        ? "border-destructive/50 text-destructive bg-destructive/10"
        : "border-border text-muted-foreground bg-accent/40";
  return <span className={`shrink-0 mt-0.5 rounded-full border px-2 py-0.5 text-[11px] ${tone}`}>{label}</span>;
}

function MessageLog({ task }: { task: TaskSnapshot }) {
  return (
    <section>
      <h2 className="font-serif text-xl mb-3">Agent messages</h2>
      <div className="rounded-lg border bg-card max-h-72 overflow-y-auto divide-y divide-border">
        {[...task.messages].reverse().map((m, i) => (
          <div key={task.messages.length - i} className="px-4 py-2">
            <div className="text-xs text-muted-foreground">
              {m.t}s · {m.from} → {m.to} · {m.type.replace(/_/g, " ")}
            </div>
            <div className="text-sm break-words">{m.content}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ReportView({ task }: { task: TaskSnapshot }) {
  const r = task.report;
  if (!r) return null;
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([reportMarkdown(task)], { type: "text/markdown" }));
    a.download = "report.md";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const points = (ps: Point[]) => (
    <ul className="list-disc pl-5 space-y-1.5 font-serif text-[1.02rem] leading-relaxed">
      {ps.map((p) => (
        <li key={p.text}>
          {p.text}
          {(p.refs ?? []).map((n) => (
            <a key={n} href={`#source-${n}`} className="citation-badge no-underline">
              {n}
            </a>
          ))}
        </li>
      ))}
    </ul>
  );
  return (
    <section>
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="font-serif text-xl">Final report</h2>
        <Button size="sm" variant="outline" onClick={download} className="gap-1.5">
          <Download size={14} /> Download
        </Button>
      </div>
      <article className="rounded-xl border bg-card p-6 space-y-5">
        <h3 className="font-serif text-2xl leading-snug">{r.title}</h3>
        {r.summary.length > 0 && (
          <div>
            <h4 className="text-xs uppercase tracking-wide text-muted-foreground mb-2">Summary</h4>
            {points(r.summary)}
          </div>
        )}
        {r.sections.map((s) => (
          <div key={s.heading}>
            <h4 className="font-serif text-lg mb-2">{s.heading}</h4>
            {points(s.points)}
          </div>
        ))}
        {r.limitations.length > 0 && (
          <div>
            <h4 className="text-xs uppercase tracking-wide text-muted-foreground mb-2">Limitations</h4>
            <ul className="list-disc pl-5 space-y-1 text-sm text-muted-foreground">
              {r.limitations.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        )}
        {r.checks && (
          <p className="text-xs text-muted-foreground border-t pt-3">
            Output check: {r.checks.verified_claims} of {r.checks.total_claims} claims verified ·{" "}
            {r.checks.points_removed} report {r.checks.points_removed === 1 ? "point" : "points"} removed.
          </p>
        )}
      </article>
    </section>
  );
}
