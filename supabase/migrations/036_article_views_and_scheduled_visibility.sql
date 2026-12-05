CREATE TABLE public.article_view_counts (
  article_id uuid PRIMARY KEY REFERENCES public.articles(id) ON DELETE CASCADE,
  views bigint NOT NULL DEFAULT 0 CHECK (views >= 0)
);
ALTER TABLE public.article_view_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.article_view_counts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.article_view_counts TO authenticated;
CREATE POLICY article_view_counts_admin_read ON public.article_view_counts
  FOR SELECT TO authenticated USING (public.fleet_actor_is('admin'));

-- Scheduled drafts become readable when due without requiring a background task.
ALTER POLICY articles_public_read ON public.articles USING (
  (status = 'published' AND published_at <= now()) OR
  (status = 'draft' AND scheduled_at <= now())
);

CREATE FUNCTION public.record_article_view(p_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.article_view_counts AS counts (article_id, views)
  SELECT id, 1 FROM public.articles
  WHERE id = p_id AND (
    (status = 'published' AND published_at <= now()) OR
    (status = 'draft' AND scheduled_at <= now())
  )
  ON CONFLICT (article_id) DO UPDATE SET views = counts.views + 1;
$$;
REVOKE ALL ON FUNCTION public.record_article_view(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_article_view(uuid) TO service_role;
