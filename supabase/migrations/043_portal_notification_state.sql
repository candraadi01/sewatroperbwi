CREATE TABLE public.portal_notification_state (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_id text NOT NULL CHECK (event_id ~ '^[a-zA-Z0-9:-]{1,120}$'),
  action text NOT NULL CHECK (action IN ('read', 'dismiss')),
  PRIMARY KEY(user_id,event_id,action)
);
ALTER TABLE public.portal_notification_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.portal_notification_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.portal_notification_state TO authenticated;
CREATE POLICY portal_notification_state_read ON public.portal_notification_state
  FOR SELECT TO authenticated USING ((SELECT auth.uid())=user_id);
CREATE POLICY portal_notification_state_insert ON public.portal_notification_state
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid())=user_id);
