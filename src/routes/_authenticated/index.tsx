import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { generateResume } from "@/lib/resume.functions";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import type { Profile, ResumeResult } from "@/lib/resume/schema";

export const Route = createFileRoute("/_authenticated/")({
  head: () => ({
    meta: [
      { title: "Resume Agent — Enterprise AI Resume Generator" },
      { name: "description", content: "Four AI agents analyze your profile, optimize for ATS, write and review a professional resume." },
      { property: "og:title", content: "Resume Agent — Enterprise AI Resume Generator" },
      { property: "og:description", content: "Four AI agents analyze your profile, optimize for ATS, write and review a professional resume." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Exp = Profile["experience"][number];
const AGENTS = ["Profile Analyzer", "ATS Optimization", "Resume Writer", "Reviewer"];

const sample = {
  full_name: "Priya Raman",
  target_role: "Senior Data Analyst",
  email: "priya.raman@example.com",
  skills: "Python, Excel, Tableau, Statistics, A/B testing, Stakeholder communication",
  experience: [
    { title: "Data Analyst", company: "Northwind Retail", start: "2021", end: "Present", description: "Built weekly sales dashboards in Tableau for 40 stores. Cleaned data with Python. Ran pricing experiments with the marketing team." },
    { title: "Junior Analyst", company: "Contoso Finance", start: "2019", end: "2021", description: "Prepared monthly reports in Excel, automated reconciliation scripts, supported audits." },
  ] as Exp[],
  projects: "Churn predictor: logistic regression model predicting customer churn with 82% accuracy",
  education: "B.Sc. Statistics, University of Pune, 2019",
  certifications: "Google Data Analytics Certificate",
  job_description: "",
};

const lines = (s: string, sep: RegExp = /\n/) => s.split(sep).map((x) => x.trim()).filter(Boolean);

function Index() {
  const [f, setF] = useState(sample);
  const run = useServerFn(generateResume);
  const m = useMutation({ mutationFn: run });
  const set = (k: keyof typeof sample) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = () => {
    const data: Profile = {
      full_name: f.full_name,
      target_role: f.target_role,
      email: f.email,
      skills: lines(f.skills, /,|\n/),
      experience: f.experience.filter((x) => x.title || x.company),
      projects: lines(f.projects).map((l) => {
        const [name, ...rest] = l.split(":");
        return { name: (name ?? "").trim(), description: rest.join(":").trim() };
      }),
      education: lines(f.education),
      certifications: lines(f.certifications),
      ...(f.job_description.trim() ? { job_description: f.job_description } : {}),
    };
    m.mutate({ data });
  };

  return (
    <div className="min-h-screen">
      <header className="app-surface border-b border-border">
        <div className="mx-auto flex max-w-7xl items-end justify-between gap-4 px-6 py-6">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">Multi-agent system</p>
            <h1 className="font-display text-3xl font-semibold sm:text-4xl">Resume Agent</h1>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <Pipeline result={m.data} pending={m.isPending} />
            <AccountMenu />
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-7xl gap-8 px-6 py-8 lg:grid-cols-[420px_minmax(0,1fr)]">
        <section className="space-y-5">
          <h2 className="font-display text-xl">Candidate profile</h2>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Full name"><Input value={f.full_name} onChange={set("full_name")} /></Field>
            <Field label="Target role"><Input value={f.target_role} onChange={set("target_role")} /></Field>
          </div>
          <Field label="Email"><Input value={f.email} onChange={set("email")} /></Field>
          <Field label="Skills (comma separated)"><Textarea rows={2} value={f.skills} onChange={set("skills")} /></Field>
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Experience</Label>
              <Button variant="ghost" size="sm" onClick={() => setF({ ...f, experience: [...f.experience, { title: "", company: "", start: "", end: "", description: "" }] })}>+ Add role</Button>
            </div>
            {f.experience.map((x, i) => {
              const upd = (k: keyof Exp) => (e: { target: { value: string } }) =>
                setF({ ...f, experience: f.experience.map((y, j) => (j === i ? { ...y, [k]: e.target.value } : y)) });
              return (
                <div key={i} className="app-surface space-y-2 rounded-md border border-border p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <Input aria-label="Job title" placeholder="Title" value={x.title} onChange={upd("title")} />
                    <Input aria-label="Company" placeholder="Company" value={x.company} onChange={upd("company")} />
                    <Input aria-label="Start" placeholder="Start" value={x.start} onChange={upd("start")} />
                    <Input aria-label="End" placeholder="End" value={x.end} onChange={upd("end")} />
                  </div>
                  <Textarea aria-label="What you did" rows={3} placeholder="What you did" value={x.description} onChange={upd("description")} />
                  <button className="text-xs text-muted-foreground underline" onClick={() => setF({ ...f, experience: f.experience.filter((_, j) => j !== i) })}>Remove</button>
                </div>
              );
            })}
          </div>
          <Field label="Projects (one per line, Name: description)"><Textarea rows={2} value={f.projects} onChange={set("projects")} /></Field>
          <Field label="Education (one per line)"><Textarea rows={2} value={f.education} onChange={set("education")} /></Field>
          <Field label="Certifications (one per line)"><Textarea rows={2} value={f.certifications} onChange={set("certifications")} /></Field>
          <Field label="Job description (optional)"><Textarea rows={3} placeholder="Paste a job posting to target it" value={f.job_description} onChange={set("job_description")} /></Field>
          <Button className="w-full" size="lg" disabled={m.isPending || !f.full_name || !f.target_role} onClick={submit}>
            {m.isPending ? "Agents working… (about a minute)" : "Generate resume"}
          </Button>
        </section>

        <section className="min-w-0">
          {m.isError && <p className="rounded-md border border-destructive p-4 text-destructive">Something went wrong. Check the profile and try again.</p>}
          {m.data?.status === "error" && <p className="rounded-md border border-destructive p-4 text-destructive">{m.data.error}</p>}
          {m.data?.status === "success" ? <Results r={m.data} /> : !m.isError && m.data?.status !== "error" && <Empty pending={m.isPending} />}
        </section>
      </main>
      <ApiDocs />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1.5"><Label>{label}</Label>{children}</div>;
}

function Pipeline({ result, pending }: { result: ResumeResult | undefined; pending: boolean }) {
  return (
    <ol className="hidden items-center gap-2 font-mono text-xs md:flex">
      {AGENTS.map((a, i) => {
        const t = result?.trace.find((x) => x.agent === a);
        const cls = t?.status === "ok" ? "border-success text-success" : t?.status === "error" ? "border-destructive text-destructive" : pending ? "border-accent animate-pulse" : "border-border text-muted-foreground";
        return (
          <li key={a} className="flex items-center gap-2">
            <span className={`rounded-full border px-3 py-1 ${cls}`}>{a}{t ? ` · ${(t.duration_ms / 1000).toFixed(1)}s` : ""}</span>
            {i < AGENTS.length - 1 && <span className="text-muted-foreground">→</span>}
          </li>
        );
      })}
    </ol>
  );
}

function Empty({ pending }: { pending: boolean }) {
  return (
    <div className="app-surface flex h-full min-h-96 flex-col items-center justify-center rounded-md border border-dashed border-border p-10 text-center">
      <p className="font-display text-2xl">{pending ? "The orchestrator is running your profile through four agents…" : "Your resume will appear here"}</p>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">Profile Analyzer → ATS Optimization → Resume Writer → Reviewer. Each returns structured JSON.</p>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="app-surface rounded-md border border-border p-4"><p className="font-mono text-xs uppercase text-muted-foreground">{k}</p><p className="mt-1 font-display text-2xl">{v}</p></div>;
}

function Chips({ items, tone = "" }: { items: string[]; tone?: string }) {
  return <div className="flex flex-wrap gap-1.5">{items.map((s) => <span key={s} className={`rounded-sm border px-2 py-0.5 text-xs ${tone || "border-border"}`}>{s}</span>)}</div>;
}

function Results({ r }: { r: ResumeResult }) {
  const a = r.profile_analysis!, ats = r.ats_optimization!, res = r.resume!, rev = r.review!;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat k="Level" v={a.candidate_level} />
        <Stat k="Experience" v={`${a.years_experience} yrs`} />
        <Stat k="ATS score" v={ats.ats_score} />
        <Stat k="Review" v={`${rev.quality_score}${rev.approved ? " ✓" : ""}`} />
      </div>
      <Tabs defaultValue="resume">
        <TabsList>
          <TabsTrigger value="resume">Resume</TabsTrigger>
          <TabsTrigger value="ats">ATS</TabsTrigger>
          <TabsTrigger value="analysis">Analysis</TabsTrigger>
          <TabsTrigger value="review">Review</TabsTrigger>
          <TabsTrigger value="json">JSON</TabsTrigger>
        </TabsList>
        <TabsContent value="resume">
          <article className="app-surface space-y-5 rounded-md border border-border p-8 shadow-sm">
            <p className="text-sm leading-relaxed">{res.professional_summary}</p>
            <div><h3 className="mb-2 font-mono text-xs uppercase tracking-widest text-primary">Experience</h3>
              {res.experience.map((e, i) => (
                <div key={i} className="mb-4">
                  <div className="flex flex-wrap justify-between gap-2"><p className="font-semibold">{e.title} · {e.company}</p><p className="text-sm text-muted-foreground">{e.dates}</p></div>
                  <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{e.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>
                </div>))}
            </div>
            <div><h3 className="mb-2 font-mono text-xs uppercase tracking-widest text-primary">Skills</h3><Chips items={res.skills} /></div>
            {res.projects.length > 0 && <div><h3 className="mb-2 font-mono text-xs uppercase tracking-widest text-primary">Projects</h3>
              {res.projects.map((p, i) => <p key={i} className="mb-1 text-sm"><span className="font-semibold">{p.name}</span> — {p.description}</p>)}</div>}
          </article>
        </TabsContent>
        <TabsContent value="ats" className="space-y-4">
          <p className="text-sm">{ats.role_targeting}</p>
          <div><p className="mb-1 text-sm font-medium">Missing keywords</p><Chips items={ats.missing_keywords} tone="border-destructive text-destructive" /></div>
          <div><p className="mb-1 text-sm font-medium">Matched keywords</p><Chips items={ats.matched_keywords} tone="border-success text-success" /></div>
          <ul className="list-disc space-y-1 pl-5 text-sm">{ats.formatting_suggestions.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </TabsContent>
        <TabsContent value="analysis" className="space-y-3 text-sm">
          <p><span className="font-medium">Primary domain:</span> {a.primary_domain}</p>
          <p className="font-medium">Strengths</p><ul className="list-disc pl-5">{a.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
          <p className="font-medium">Gaps</p><ul className="list-disc pl-5">{a.gaps.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </TabsContent>
        <TabsContent value="review" className="space-y-2 text-sm">
          {rev.issues.length === 0 ? <p>No issues found.</p> : rev.issues.map((x, i) => <p key={i}><span className="mr-2 rounded-sm bg-secondary px-1.5 font-mono text-xs uppercase">{x.category}</span>{x.detail}</p>)}
          <p className="text-muted-foreground">All issues above were corrected in the final resume.</p>
        </TabsContent>
        <TabsContent value="json">
          <pre className="max-h-[600px] overflow-auto rounded-md bg-foreground p-4 font-mono text-xs text-background">{JSON.stringify(r, null, 2)}</pre>
        </TabsContent>
      </Tabs>
      <p className="font-mono text-xs text-muted-foreground">request_id {r.request_id} · {r.model} · {(r.total_duration_ms / 1000).toFixed(1)}s total</p>
    </div>
  );
}

function ApiDocs() {
  return (
    <footer className="app-surface-quiet border-t border-border">
      <div className="mx-auto max-w-7xl space-y-3 px-6 py-10">
        <h2 className="font-display text-xl">REST API</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          <code className="font-mono">POST /api/public/v1/resume</code> with a Bearer API key (the <code className="font-mono">RESUME_API_KEY</code> secret). Requests are validated, run through the orchestrator, and return the structured JSON shown in the JSON tab. Every request and agent step is written to the server logs with its request_id.
        </p>
        <pre className="overflow-auto rounded-md bg-foreground p-4 font-mono text-xs text-background">{`curl -X POST https://<your-app>/api/public/v1/resume \\
  -H "Authorization: Bearer $RESUME_API_KEY" -H "Content-Type: application/json" \\
  -d '{"full_name":"Priya Raman","target_role":"Senior Data Analyst","skills":["Python","Tableau"]}'`}</pre>
      </div>
    </footer>
  );
}

function AccountMenu() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
  }, []);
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
