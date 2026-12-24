SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "enquiry_reply" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"form_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"created_by" text NOT NULL,
	"recipient_email" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"first_attempt_at" timestamp with time zone,
	"available_at" timestamp with time zone NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"provider_id" uuid,
	"accepted_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiry_reply_provider" UNIQUE("provider_id"),
	CONSTRAINT "enquiry_reply_body" CHECK (char_length("enquiry_reply"."body") between 1 and 5000 and btrim("enquiry_reply"."body")<>''),
	CONSTRAINT "enquiry_reply_recipient" CHECK (char_length("enquiry_reply"."recipient_email") between 3 and 254),
	CONSTRAINT "enquiry_reply_attempts" CHECK ("enquiry_reply"."attempts" between 0 and 8),
	CONSTRAINT "enquiry_reply_lease" CHECK (("enquiry_reply"."status"='sending' and "enquiry_reply"."lease_token" is not null and "enquiry_reply"."lease_until" is not null and "enquiry_reply"."first_attempt_at" is not null) or ("enquiry_reply"."status"<>'sending' and "enquiry_reply"."lease_token" is null and "enquiry_reply"."lease_until" is null)),
	CONSTRAINT "enquiry_reply_state" CHECK (("enquiry_reply"."status" in ('pending','sending','accepted','delivered','bounced','complained','failed','suppressed') and "enquiry_reply"."reason" is null) or ("enquiry_reply"."status"='cancelled' and coalesce("enquiry_reply"."reason",'') in ('undone','deleted')) or ("enquiry_reply"."status"='needs_action' and coalesce("enquiry_reply"."reason",'') in ('sender-unavailable','configuration','provider-rejected','idempotency-expired','attempts-exhausted')))
);
--> statement-breakpoint
ALTER TABLE "enquiry_reply" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "enquiry_state" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"form_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"state" text NOT NULL,
	"until" timestamp with time zone,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiry_state_value" CHECK (("enquiry_state"."state"='later' and "enquiry_state"."until" is not null) or ("enquiry_state"."state"='done' and "enquiry_state"."until" is null))
);
--> statement-breakpoint
ALTER TABLE "enquiry_state" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "enquiry_reply" ADD CONSTRAINT "enquiry_reply_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_reply" ADD CONSTRAINT "enquiry_reply_response_fk" FOREIGN KEY ("workspace_id","form_id","version_id","session_id") REFERENCES "public"."response_session"("workspace_id","form_id","version_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_state" ADD CONSTRAINT "enquiry_state_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_state" ADD CONSTRAINT "enquiry_state_response_fk" FOREIGN KEY ("workspace_id","form_id","version_id","session_id") REFERENCES "public"."response_session"("workspace_id","form_id","version_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "enquiry_reply_working" ON "enquiry_reply" USING btree ("session_id") WHERE "enquiry_reply"."status" in ('pending','sending','accepted','delivered','complained');--> statement-breakpoint
CREATE INDEX "enquiry_reply_workspace_idx" ON "enquiry_reply" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "enquiry_reply_due_idx" ON "enquiry_reply" USING btree ("available_at") WHERE "enquiry_reply"."status" in ('pending','sending');--> statement-breakpoint
CREATE INDEX "enquiry_state_workspace_idx" ON "enquiry_state" USING btree ("workspace_id");--> statement-breakpoint
CREATE POLICY "enquiry_reply_read" ON "enquiry_reply" AS PERMISSIVE FOR SELECT TO "snapform_runtime" USING ("enquiry_reply"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "enquiry_reply"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and true));--> statement-breakpoint
CREATE POLICY "enquiry_state_read" ON "enquiry_state" AS PERMISSIVE FOR SELECT TO "snapform_runtime" USING ("enquiry_state"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "enquiry_state"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and true));--> statement-breakpoint
CREATE POLICY "enquiry_state_create" ON "enquiry_state" AS PERMISSIVE FOR INSERT TO "snapform_runtime" WITH CHECK ("enquiry_state"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "enquiry_state"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and m.role in ('owner', 'editor')) and "enquiry_state"."updated_by"=current_setting('snapform.user_id',true));--> statement-breakpoint
CREATE POLICY "enquiry_state_update" ON "enquiry_state" AS PERMISSIVE FOR UPDATE TO "snapform_runtime" USING ("enquiry_state"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "enquiry_state"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and m.role in ('owner', 'editor'))) WITH CHECK ("enquiry_state"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "enquiry_state"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and m.role in ('owner', 'editor')) and "enquiry_state"."updated_by"=current_setting('snapform.user_id',true));--> statement-breakpoint
CREATE POLICY "enquiry_state_delete" ON "enquiry_state" AS PERMISSIVE FOR DELETE TO "snapform_runtime" USING ("enquiry_state"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "enquiry_state"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and m.role in ('owner', 'editor')));
--> statement-breakpoint
REVOKE ALL ON TABLE public.enquiry_state,public.enquiry_reply FROM PUBLIC,snapform_runtime,snapform_jobs;
--> statement-breakpoint
GRANT SELECT,INSERT,UPDATE,DELETE ON public.enquiry_state TO snapform_runtime;
--> statement-breakpoint
-- Read only: replies are written by the two functions below and sent by Jobs.
GRANT SELECT ON public.enquiry_reply TO snapform_runtime;
--> statement-breakpoint
-- The first answered email question, as owner_email_summary reads it.
CREATE FUNCTION public.enquiry_recipient(definition jsonb,answers jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT btrim(answers->(q.block->>'id')->>'value')
 FROM jsonb_path_query(definition,'$.pages[*].blocks[*] ? (@.type == "email")') WITH ORDINALITY q(block,position)
 WHERE answers->(q.block->>'id')->>'state'='value' AND jsonb_typeof(answers->(q.block->>'id')->'value')='string'
  AND char_length(btrim(answers->(q.block->>'id')->>'value')) BETWEEN 3 AND 254
 ORDER BY q.position LIMIT 1
$$;
--> statement-breakpoint
-- Queues one reply to the client who submitted the response, ten seconds ahead.
-- The caller names the address it showed the sender; a different one is refused.
-- Repeating a request with the same id and text returns without a second reply.
CREATE FUNCTION public.queue_enquiry_reply(requested_workspace uuid,requested_response uuid,requested_id uuid,requested_recipient text,requested_body text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor text:=current_setting('snapform.user_id',true); target record; existing public.enquiry_reply;
BEGIN
 IF requested_workspace::text IS DISTINCT FROM current_setting('snapform.workspace_id',true) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM 1 FROM public.workspace w WHERE w.id=requested_workspace FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.membership m JOIN public."user" u ON u.id=m.user_id
  WHERE m.workspace_id=requested_workspace AND m.user_id=actor AND m.role IN('owner','editor') AND u.email_verified) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT r.form_id,r.version_id,public.enquiry_recipient(v.definition,r.answers) AS recipient INTO target
 FROM public.response_session r
 JOIN public.form_version v ON v.workspace_id=r.workspace_id AND v.form_id=r.form_id AND v.id=r.version_id
 WHERE r.id=requested_response AND r.workspace_id=requested_workspace AND r.status='submitted';
 IF NOT FOUND OR public.pending_target_deletion(requested_workspace,requested_response) THEN RAISE EXCEPTION 'RESPONSE_NOT_FOUND'; END IF;
 SELECT * INTO existing FROM public.enquiry_reply e WHERE e.id=requested_id;
 IF FOUND THEN
  IF existing.workspace_id=requested_workspace AND existing.session_id=requested_response
   AND existing.created_by=actor AND existing.body=requested_body THEN RETURN; END IF;
  RAISE EXCEPTION 'REPLY_CONFLICT';
 END IF;
 IF target.recipient IS NULL OR lower(target.recipient) IS DISTINCT FROM lower(requested_recipient) THEN RAISE EXCEPTION 'RECIPIENT_UNAVAILABLE'; END IF;
 IF EXISTS(SELECT 1 FROM public.enquiry_reply e WHERE e.session_id=requested_response
  AND e.status IN('pending','sending','accepted','delivered','complained')) THEN RAISE EXCEPTION 'ALREADY_ANSWERED'; END IF;
 IF (SELECT count(*) FROM public.enquiry_reply e WHERE e.workspace_id=requested_workspace
  AND e.created_at>now()-interval '24 hours' AND e.status<>'cancelled')>=50 THEN RAISE EXCEPTION 'REPLY_LIMIT_REACHED'; END IF;
 INSERT INTO public.enquiry_reply(id,session_id,workspace_id,form_id,version_id,created_by,recipient_email,body,available_at)
 VALUES(requested_id,requested_response,requested_workspace,target.form_id,target.version_id,actor,target.recipient,requested_body,now()+interval '10 seconds');
END $$;
--> statement-breakpoint
-- True when the reply will not be sent. A claim holds the row lock, so the
-- update waits for it and then finds the reply already leaving.
CREATE FUNCTION public.undo_enquiry_reply(requested_workspace uuid,requested_response uuid,requested_id uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor text:=current_setting('snapform.user_id',true);
BEGIN
 IF requested_workspace::text IS DISTINCT FROM current_setting('snapform.workspace_id',true)
  OR NOT EXISTS(SELECT 1 FROM public.membership m WHERE m.workspace_id=requested_workspace AND m.user_id=actor AND m.role IN('owner','editor')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE public.enquiry_reply e SET status='cancelled',reason='undone',updated_at=now()
 WHERE e.id=requested_id AND e.workspace_id=requested_workspace AND e.session_id=requested_response
  AND e.created_by=actor AND e.status='pending' AND e.attempts=0;
 IF FOUND THEN RETURN true; END IF;
 RETURN EXISTS(SELECT 1 FROM public.enquiry_reply e WHERE e.id=requested_id AND e.workspace_id=requested_workspace
  AND e.session_id=requested_response AND e.created_by=actor AND e.status='cancelled');
END $$;
--> statement-breakpoint
CREATE FUNCTION public.claim_enquiry_replies(requested_limit integer,requested_id uuid DEFAULT NULL)
RETURNS TABLE(id uuid,lease_token uuid,recipient text,first_attempt_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item record; stop_reason text;
BEGIN
 IF requested_limit IS NULL OR requested_limit NOT BETWEEN 1 AND 5 THEN RETURN; END IF;
 FOR item IN SELECT e.* FROM public.enquiry_reply e
  WHERE (e.status='pending' OR (e.status='sending' AND e.lease_until<=now()))
   AND e.available_at<=now() AND (requested_id IS NULL OR e.id=requested_id)
  ORDER BY e.available_at,e.id LIMIT requested_limit FOR UPDATE OF e SKIP LOCKED
 LOOP
  stop_reason:=CASE WHEN item.first_attempt_at<=now()-interval '23 hours' THEN 'idempotency-expired'
   WHEN item.attempts>=8 THEN 'attempts-exhausted' ELSE NULL END;
  IF stop_reason IS NOT NULL THEN
   UPDATE public.enquiry_reply e SET status='needs_action',reason=stop_reason,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE e.id=item.id;
  ELSE
   RETURN QUERY UPDATE public.enquiry_reply e SET status='sending',attempts=e.attempts+1,
    first_attempt_at=coalesce(e.first_attempt_at,now()),lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes',updated_at=now()
    WHERE e.id=item.id RETURNING e.id,e.lease_token,e.recipient_email,e.first_attempt_at;
  END IF;
 END LOOP;
END $$;
--> statement-breakpoint
-- The last check before the provider call, and the only way Jobs reads a reply.
CREATE FUNCTION public.prepare_enquiry_reply(requested_id uuid,requested_token uuid)
RETURNS TABLE(business text,reply_to text,form_title text,submitted_at timestamptz,body text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target_workspace uuid; item public.enquiry_reply; problem text;
BEGIN
 SELECT e.workspace_id INTO target_workspace FROM public.enquiry_reply e WHERE e.id=requested_id;
 IF NOT FOUND THEN RETURN; END IF;
 -- Same lock order as deletion and queueing; never held across provider HTTP.
 PERFORM 1 FROM public.workspace w WHERE w.id=target_workspace FOR UPDATE;
 SELECT * INTO item FROM public.enquiry_reply e WHERE e.id=requested_id AND e.status='sending'
  AND e.lease_token=requested_token AND e.lease_until>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 problem:=CASE
  WHEN public.pending_target_deletion(item.workspace_id,item.session_id) THEN 'deleted'
  WHEN NOT EXISTS(SELECT 1 FROM public.membership m JOIN public."user" u ON u.id=m.user_id
   WHERE m.workspace_id=item.workspace_id AND m.user_id=item.created_by AND m.role IN('owner','editor') AND u.email_verified) THEN 'sender-unavailable'
  WHEN item.first_attempt_at<=clock_timestamp()-interval '23 hours' THEN 'idempotency-expired'
  ELSE NULL END;
 IF problem IS NOT NULL THEN
  UPDATE public.enquiry_reply e SET status=CASE WHEN problem='deleted' THEN 'cancelled' ELSE 'needs_action' END,
   reason=problem,lease_token=NULL,lease_until=NULL,updated_at=clock_timestamp() WHERE e.id=item.id;
  RETURN;
 END IF;
 RETURN QUERY SELECT w.name,u.email,left(coalesce(v.definition->>'title',''),120),r.submitted_at,item.body
 FROM public.response_session r
 JOIN public.form_version v ON v.workspace_id=r.workspace_id AND v.form_id=r.form_id AND v.id=r.version_id
 JOIN public.workspace w ON w.id=r.workspace_id
 JOIN public."user" u ON u.id=item.created_by
 WHERE r.id=item.session_id AND r.workspace_id=item.workspace_id;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.record_enquiry_reply(requested_id uuid,requested_token uuid,outcome text,provider uuid,problem text,retry_seconds integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF COALESCE(((outcome='accepted' AND provider IS NOT NULL AND problem IS NULL)
  OR (outcome='retry' AND provider IS NULL AND problem IS NOT DISTINCT FROM 'provider-unavailable' AND retry_seconds BETWEEN 60 AND 3600)
  OR (outcome='needs_action' AND provider IS NULL AND coalesce(problem,'') IN('configuration','provider-rejected','idempotency-expired')))
  ,false) IS NOT TRUE THEN RETURN false; END IF;
 UPDATE public.enquiry_reply e SET
  status=CASE WHEN outcome='retry' THEN CASE WHEN e.attempts>=8 THEN 'needs_action' ELSE 'pending' END ELSE outcome END,
  reason=CASE WHEN outcome='retry' AND e.attempts>=8 THEN 'attempts-exhausted' WHEN outcome='needs_action' THEN problem ELSE NULL END,
  provider_id=CASE WHEN outcome='accepted' THEN provider ELSE e.provider_id END,
  accepted_at=CASE WHEN outcome='accepted' THEN now() ELSE e.accepted_at END,
  available_at=CASE WHEN outcome='retry' THEN now()+make_interval(secs=>retry_seconds) ELSE e.available_at END,
  lease_token=NULL,lease_until=NULL,updated_at=now()
 WHERE e.id=requested_id AND e.lease_token=requested_token AND e.lease_until>now() AND e.status='sending';
 RETURN FOUND;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.record_reply_provider_status(requested_id uuid,provider uuid,recipient text,incoming text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF incoming IS NULL OR incoming NOT IN('accepted','delivered','bounced','complained','failed','suppressed')
  OR provider IS NULL OR recipient IS NULL THEN RETURN false; END IF;
 UPDATE public.enquiry_reply e SET status=incoming,reason=NULL,provider_id=provider,
  accepted_at=coalesce(e.accepted_at,now()),lease_token=NULL,lease_until=NULL,updated_at=now()
 WHERE e.id=requested_id AND lower(e.recipient_email)=lower(recipient) AND e.first_attempt_at IS NOT NULL
  AND (e.provider_id IS NULL OR e.provider_id=provider)
  AND CASE incoming WHEN 'complained' THEN 6 WHEN 'bounced' THEN 5 WHEN 'failed' THEN 5 WHEN 'suppressed' THEN 5 WHEN 'delivered' THEN 4 WHEN 'accepted' THEN 3 ELSE 0 END
   > CASE e.status WHEN 'complained' THEN 6 WHEN 'bounced' THEN 5 WHEN 'failed' THEN 5 WHEN 'suppressed' THEN 5 WHEN 'delivered' THEN 4 WHEN 'accepted' THEN 3 ELSE 0 END;
 RETURN FOUND;
EXCEPTION WHEN unique_violation THEN
 -- A late receipt for an uncertain send, after the owner already sent again.
 RETURN false;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.enquiry_recipient(jsonb,jsonb),public.queue_enquiry_reply(uuid,uuid,uuid,text,text),
 public.undo_enquiry_reply(uuid,uuid,uuid),public.claim_enquiry_replies(integer,uuid),public.prepare_enquiry_reply(uuid,uuid),
 public.record_enquiry_reply(uuid,uuid,text,uuid,text,integer),public.record_reply_provider_status(uuid,uuid,text,text)
 FROM PUBLIC,snapform_runtime,snapform_jobs;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.queue_enquiry_reply(uuid,uuid,uuid,text,text),public.undo_enquiry_reply(uuid,uuid,uuid) TO snapform_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.claim_enquiry_replies(integer,uuid),public.prepare_enquiry_reply(uuid,uuid),
 public.record_enquiry_reply(uuid,uuid,text,uuid,text,integer),public.record_reply_provider_status(uuid,uuid,text,text) TO snapform_jobs;
