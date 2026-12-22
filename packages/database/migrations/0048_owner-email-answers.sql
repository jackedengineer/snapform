SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
-- Owner emails carry the client's answers. Jobs reads one response, with the exact
-- form version it answered, only for a delivery it currently holds. The fences are
-- those of owner_email_summary: emails still on, response submitted, no deletion pending.
CREATE FUNCTION public.owner_email_answers(requested_id uuid,requested_token uuid)
RETURNS TABLE(definition jsonb,answers jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT v.definition,r.answers
 FROM public.response_email_delivery e
 JOIN public.form_email_settings s ON s.workspace_id=e.workspace_id AND s.form_id=e.form_id AND s.enabled
 JOIN public.response_session r ON r.id=e.session_id AND r.workspace_id=e.workspace_id AND r.form_id=e.form_id AND r.status='submitted'
 JOIN public.form_version v ON v.workspace_id=r.workspace_id AND v.form_id=r.form_id AND v.id=r.version_id
 WHERE e.id=requested_id AND e.status='sending' AND e.lease_token=requested_token AND e.lease_until>clock_timestamp()
  AND NOT public.pending_target_deletion(e.workspace_id,e.session_id)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.owner_email_answers(uuid,uuid) FROM PUBLIC,snapform_runtime,snapform_jobs;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.owner_email_answers(uuid,uuid) TO snapform_jobs;
