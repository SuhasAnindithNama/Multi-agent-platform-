ALTER TABLE public.runs ADD COLUMN provider text, ADD COLUMN model text, ADD COLUMN workflow text NOT NULL DEFAULT 'ask';
ALTER TABLE public.run_steps ADD COLUMN workflow text NOT NULL DEFAULT 'ask';

CREATE OR REPLACE FUNCTION public.match_chunks_scoped(owner uuid, query_embedding text, match_count int DEFAULT 6, doc uuid DEFAULT NULL)
RETURNS TABLE (id uuid, document_id uuid, document_name text, text text, distance float)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  SELECT c.id, c.document_id, d.name, c.text, (c.embedding <=> query_embedding::extensions.vector) AS distance
  FROM public.chunks c JOIN public.documents d ON d.id = c.document_id
  WHERE c.user_id = owner AND (doc IS NULL OR c.document_id = doc)
  ORDER BY c.embedding <=> query_embedding::extensions.vector
  LIMIT match_count
$$;
REVOKE EXECUTE ON FUNCTION public.match_chunks_scoped(uuid, text, int, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.match_chunks_scoped(uuid, text, int, uuid) TO authenticated, service_role;