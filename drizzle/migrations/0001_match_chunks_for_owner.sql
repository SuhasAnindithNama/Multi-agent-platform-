CREATE OR REPLACE FUNCTION public.match_chunks_for(owner uuid, query_embedding text, match_count int DEFAULT 6)
RETURNS TABLE (id uuid, document_id uuid, document_name text, text text, distance float)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public, extensions AS $$
  SELECT c.id, c.document_id, d.name, c.text, (c.embedding <=> query_embedding::extensions.vector) AS distance
  FROM public.chunks c JOIN public.documents d ON d.id = c.document_id
  WHERE c.user_id = owner
  ORDER BY c.embedding <=> query_embedding::extensions.vector
  LIMIT match_count
$$;
REVOKE EXECUTE ON FUNCTION public.match_chunks_for(uuid, text, int) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_chunks_for(uuid, text, int) TO service_role;