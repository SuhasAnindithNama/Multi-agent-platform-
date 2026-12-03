CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

CREATE TABLE public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL,
  sha256 text NOT NULL,
  chunk_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, sha256)
);
CREATE TABLE public.chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  document_id uuid NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  ordinal int NOT NULL,
  text text NOT NULL,
  char_start int NOT NULL,
  char_end int NOT NULL,
  embedding extensions.vector(3072) NOT NULL
);
CREATE INDEX chunks_document_id_idx ON public.chunks(document_id);
CREATE INDEX chunks_user_id_idx ON public.chunks(user_id);
CREATE TABLE public.runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  question text NOT NULL,
  status text NOT NULL DEFAULT 'running',
  answer jsonb,
  reason text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX runs_user_started_idx ON public.runs(user_id, started_at DESC);
CREATE TABLE public.run_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  run_id uuid NOT NULL REFERENCES public.runs(id) ON DELETE CASCADE,
  agent text NOT NULL,
  input jsonb,
  output jsonb,
  latency_ms int NOT NULL DEFAULT 0,
  tokens_in int,
  tokens_out int,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX run_steps_run_id_idx ON public.run_steps(run_id);
CREATE INDEX run_steps_user_id_idx ON public.run_steps(user_id);
CREATE TABLE public.claim_checks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  run_id uuid NOT NULL REFERENCES public.runs(id) ON DELETE CASCADE,
  attempt int NOT NULL DEFAULT 1,
  claim_index int NOT NULL,
  claim text NOT NULL,
  chunk_id uuid,
  verdict text NOT NULL,
  reason text
);
CREATE INDEX claim_checks_run_id_idx ON public.claim_checks(run_id);
CREATE INDEX claim_checks_user_id_idx ON public.claim_checks(user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.documents, public.chunks, public.runs, public.run_steps, public.claim_checks TO authenticated;
GRANT ALL ON public.documents, public.chunks, public.runs, public.run_steps, public.claim_checks TO service_role;

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.run_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_checks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own documents" ON public.documents FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "own chunks" ON public.chunks FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "own runs" ON public.runs FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "own run_steps" ON public.run_steps FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY "own claim_checks" ON public.claim_checks FOR ALL TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

CREATE OR REPLACE FUNCTION public.match_chunks(query_embedding text, match_count int DEFAULT 6)
RETURNS TABLE (id uuid, document_id uuid, document_name text, text text, distance float)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  SELECT c.id, c.document_id, d.name, c.text, (c.embedding <=> query_embedding::extensions.vector) AS distance
  FROM public.chunks c JOIN public.documents d ON d.id = c.document_id
  WHERE c.user_id = (select auth.uid())
  ORDER BY c.embedding <=> query_embedding::extensions.vector
  LIMIT match_count
$$;
REVOKE EXECUTE ON FUNCTION public.match_chunks(text, int) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.match_chunks(text, int) TO authenticated, service_role;