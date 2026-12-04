import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { askQuestion, compareDocuments, deleteDocument, getRun, listDocuments, listRuns, uploadDocument } from "@/lib/grounded.functions";
import type { AnswerClaim, CompareAnswer } from "@/lib/grounded/core";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Grounded Answers — cited answers from your documents" },
      { name: "description", content: "Upload documents and ask questions. Four agents answer, and every claim cites a verified passage." },
    ],
  }),
  component: Home,
});

const AGENTS = ["Planner", "Retriever", "Answerer", "Verifier"];
const STATUS_LABEL: Record<string, string> = { passed: "Passed", insufficient_evidence: "Not enough evidence", error: "Error", running: "Running" };
const statusTone = (s: string) => (s === "passed" ? "border-success text-success" : s === "error" ? "border-destructive text-destructive" : "border-accent text-foreground");

function Home() {
  const qc = useQueryClient();
  const docsFn = useServerFn(listDocuments);
  const runsFn = useServerFn(listRuns);
  const docs = useQuery({ queryKey: ["documents"], queryFn: () => docsFn() });
  const runs = useQuery({ queryKey: ["runs"], queryFn: () => runsFn() });
  const [runId, setRunId] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const askFn = useServerFn(askQuestion);
  const ask = useMutation({
    mutationFn: askFn,
    onSuccess: (r) => { setRunId(r.run_id); qc.invalidateQueries({ queryKey: ["runs"] }); },
  });
  const [cmp, setCmp] = useState({ question: "", document_a: "", document_b: "" });
  const compareFn = useServerFn(compareDocuments);
  const comp = useMutation({
    mutationFn: compareFn,
    onSuccess: (r) => { setRunId(r.run_id); qc.invalidateQueries({ queryKey: ["runs"] }); },
  });
  const pending = ask.isPending || comp.isPending;
  const hasDocs = (docs.data?.length ?? 0) > 0;

  return (
    <div className="min-h-screen">
      <header className="app-surface border-b border-border">
        <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-end gap-4 px-6 py-6">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">Multi-agent system</p>
            <h1 className="truncate font-display text-3xl font-semibold sm:text-4xl">Grounded Answers</h1>
          </div>
          <AccountMenu />
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-8 px-6 py-8 lg:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="space-y-8">
          <Documents docs={docs.data ?? []} loading={docs.isLoading} />
          <section className="space-y-3">
            <h2 className="font-display text-xl">Recent runs</h2>
            {(runs.data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No questions asked yet.</p>}
            <ul className="space-y-1.5">
              {(runs.data ?? []).map((r) => (
                <li key={r.id}>
                  <button onClick={() => setRunId(r.id)} className={`app-surface w-full rounded-md border p-2.5 text-left text-sm ${runId === r.id ? "border-primary" : "border-border"}`}>
                    <span className="line-clamp-2">{r.question}</span>
                    <span className={`mt-1 inline-block rounded-full border px-2 font-mono text-[10px] uppercase ${statusTone(r.status)}`}>{STATUS_LABEL[r.status] ?? r.status}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </aside>

        <section className="min-w-0 space-y-6">
          <Tabs defaultValue="ask">
          <TabsList>
            <TabsTrigger value="ask">Ask</TabsTrigger>
            <TabsTrigger value="compare">Compare</TabsTrigger>
          </TabsList>
          <TabsContent value="ask">
          <div className="app-surface space-y-3 rounded-md border border-border p-5">
            <label htmlFor="q" className="font-display text-xl">Ask a question</label>
            <Textarea id="q" rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={hasDocs ? "e.g. How long do refunds take?" : "Upload a document first"} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <ol className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
                {AGENTS.map((a, i) => (
                  <li key={a} className="flex items-center gap-1.5">
                    <span className={`rounded-full border px-2.5 py-0.5 ${pending ? "border-accent animate-pulse" : "border-border text-muted-foreground"}`}>{a}</span>
                    {i < AGENTS.length - 1 && <span className="text-muted-foreground">→</span>}
                  </li>
                ))}
              </ol>
              <Button disabled={pending || question.trim().length < 3 || !hasDocs} onClick={() => ask.mutate({ data: { question } })}>
                {ask.isPending ? "Agents working…" : "Ask"}
              </Button>
            </div>
            {ask.isError && <p className="text-sm text-destructive">Something went wrong. Please try again.</p>}
          </div>
          </TabsContent>
          <TabsContent value="compare">
            <div className="app-surface space-y-3 rounded-md border border-border p-5">
              <p className="font-display text-xl">Compare two documents</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["document_a", "document_b"] as const).map((k, i) => (
                  <label key={k} className="space-y-1 text-sm">
                    <span className="font-mono text-xs uppercase text-muted-foreground">Document {i === 0 ? "A" : "B"}</span>
                    <select aria-label={`Document ${i === 0 ? "A" : "B"}`} className="w-full rounded-md border border-input bg-background px-3 py-2" value={cmp[k]} onChange={(e) => setCmp({ ...cmp, [k]: e.target.value })}>
                      <option value="">Choose…</option>
                      {(docs.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <Textarea aria-label="Comparison question" rows={2} value={cmp.question} onChange={(e) => setCmp({ ...cmp, question: e.target.value })} placeholder="e.g. How do the two policies differ on refund timing?" />
              <div className="flex justify-end">
                <Button disabled={pending || cmp.question.trim().length < 3 || !cmp.document_a || !cmp.document_b || cmp.document_a === cmp.document_b} onClick={() => comp.mutate({ data: cmp })}>
                  {comp.isPending ? "Agents working…" : "Compare"}
                </Button>
              </div>
              {cmp.document_a && cmp.document_a === cmp.document_b && <p className="text-sm text-muted-foreground">Pick two different documents.</p>}
              {comp.isError && <p className="text-sm text-destructive">Something went wrong. Please try again.</p>}
            </div>
          </TabsContent>
          </Tabs>
          {runId ? <RunView key={runId} id={runId} /> : (
            <div className="app-surface rounded-md border border-dashed border-border p-10 text-center">
              <p className="font-display text-2xl">Answers appear here — only with citations</p>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">The Verifier checks every claim against the passage it cites. Unsupported claims are dropped, and if the documents can't answer, you'll be told so instead of getting a guess.</p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

type Doc = { id: string; name: string; chunk_count: number; created_at: string };
function Documents({ docs, loading }: { docs: Doc[]; loading: boolean }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const up = useServerFn(uploadDocument);
  const del = useServerFn(deleteDocument);
  const upload = useMutation({
    mutationFn: async (file: File) => up({ data: { name: file.name, text: await file.text() } }),
    onSuccess: (r) => { setMsg(r.duplicate ? "Already uploaded — kept the existing copy." : `Added ${r.chunk_count} passages.`); qc.invalidateQueries({ queryKey: ["documents"] }); },
    onError: () => setMsg("Upload failed. Only .md and .txt files are supported."),
  });
  const remove = useMutation({ mutationFn: del, onSuccess: () => qc.invalidateQueries({ queryKey: ["documents"] }) });
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl">Documents</h2>
        <Button size="sm" variant="outline" disabled={upload.isPending} onClick={() => input.current?.click()}>{upload.isPending ? "Uploading…" : "Upload .md / .txt"}</Button>
        <input ref={input} type="file" accept=".md,.txt,text/markdown,text/plain" className="hidden" data-testid="file-input"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) { setMsg(null); upload.mutate(f); } e.target.value = ""; }} />
      </div>
      {msg && <p className="text-xs text-muted-foreground">{msg}</p>}
      {!loading && docs.length === 0 && <p className="text-sm text-muted-foreground">No documents yet. Upload a Markdown or text file to start.</p>}
      <ul className="space-y-1.5">
        {docs.map((d) => (
          <li key={d.id} className="app-surface grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-border p-2.5 text-sm">
            <div className="min-w-0"><p className="truncate font-medium">{d.name}</p><p className="font-mono text-xs text-muted-foreground">{d.chunk_count} passages</p></div>
            <button className="text-xs text-muted-foreground underline" onClick={() => remove.mutate({ data: { id: d.id } })}>Remove</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RunView({ id }: { id: string }) {
  const fn = useServerFn(getRun);
  const q = useQuery({ queryKey: ["run", id], queryFn: () => fn({ data: { id } }) });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading run…</p>;
  if (!q.data) return <p className="text-sm text-muted-foreground">Run not found.</p>;
  const { run, steps, claim_checks } = q.data;
  const isCompare = run.workflow === "compare";
  const askAnswer = (!isCompare && Array.isArray(run.answer) ? run.answer : []) as unknown as AnswerClaim[];
  const cmpAnswer = (isCompare && run.answer && !Array.isArray(run.answer) ? run.answer : { agreements: [], differences: [] }) as unknown as CompareAnswer;
  const total = steps.reduce((s, x) => s + x.latency_ms, 0);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <span className={`inline-block rounded-full border px-3 py-0.5 font-mono text-xs uppercase ${statusTone(run.status)}`}>{STATUS_LABEL[run.status] ?? run.status}</span>
        <h2 className="font-display text-2xl">{run.question}</h2>
        {run.reason && <p className="text-sm text-muted-foreground">{run.reason}</p>}
        <p className="font-mono text-xs text-muted-foreground">{isCompare ? "compare" : "ask"} · {run.provider ?? "gateway"} · {run.model ?? "—"}</p>
      </div>
      {!isCompare && askAnswer.length > 0 && <Claims items={askAnswer} />}
      {isCompare && (["agreements", "differences"] as const).map((k) => cmpAnswer[k].length > 0 && (
        <div key={k} className="space-y-2">
          <h3 className="font-mono text-xs uppercase tracking-widest text-primary">{k === "agreements" ? "Agreements" : "Differences"}</h3>
          <Claims items={cmpAnswer[k]} />
        </div>
      ))}
      <div className="space-y-2">
        <h3 className="font-mono text-xs uppercase tracking-widest text-primary">Trace · {(total / 1000).toFixed(1)}s</h3>
        <ul className="space-y-1">
          {steps.map((s) => (
            <li key={s.id} className="app-surface grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-md border border-border px-3 py-2 text-sm">
              <span className="min-w-0 truncate">{s.agent}{s.error && <span className="text-destructive"> — {s.error}</span>}</span>
              <span className="font-mono text-xs text-muted-foreground">{(s.latency_ms / 1000).toFixed(1)}s{s.tokens_in != null ? ` · ${s.tokens_in}→${s.tokens_out} tok` : ""}</span>
            </li>
          ))}
        </ul>
      </div>
      {claim_checks.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-mono text-xs uppercase tracking-widest text-primary">Verifier decisions</h3>
          <ul className="space-y-1 text-sm">
            {claim_checks.filter((c, i, a) => a.findIndex((x) => x.attempt === c.attempt && x.claim_index === c.claim_index) === i).map((c) => (
              <li key={c.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                <span className={`h-fit rounded-sm border px-1.5 font-mono text-[10px] uppercase ${c.verdict === "pass" ? "border-success text-success" : "border-destructive text-destructive"}`}>{c.verdict}{c.attempt > 1 ? " · retry" : ""}</span>
                <span className="min-w-0"><span>{c.claim}</span> <span className="text-muted-foreground">— {c.reason}</span></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Claims({ items }: { items: AnswerClaim[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <article className="app-surface space-y-4 rounded-md border border-border p-6">
      {items.map((c, i) => (
        <div key={i} className="space-y-1.5">
          <p className="leading-relaxed">{c.claim}{" "}
            {c.citations.map((ct, j) => (
              <button key={j} onClick={() => setOpen(open === `${i}-${j}` ? null : `${i}-${j}`)} className="ml-0.5 rounded-sm border border-primary px-1 align-super font-mono text-[10px] text-primary">{ct.document}</button>
            ))}
          </p>
          {c.citations.map((ct, j) => open === `${i}-${j}` && (
            <blockquote key={j} className="border-l-2 border-primary pl-3 text-sm text-muted-foreground whitespace-pre-wrap">{ct.quote}</blockquote>
          ))}
        </div>
      ))}
    </article>
  );
}

function AccountMenu() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null)); }, []);
  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };
  return (
    <div className="flex items-center gap-3">
      {email && <span className="hidden max-w-[200px] truncate text-xs text-muted-foreground md:inline">{email}</span>}
      <Button variant="outline" size="sm" onClick={signOut}>Sign out</Button>
    </div>
  );
}
