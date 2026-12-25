SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "call_email" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"call_id" uuid NOT NULL,
	"change" integer NOT NULL,
	"audience" text NOT NULL,
	"kind" text NOT NULL,
	"recipient_email" text NOT NULL,
	"time_zone" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reason" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"first_attempt_at" timestamp with time zone,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"provider_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "call_email_change" UNIQUE("call_id","change","audience"),
	CONSTRAINT "call_email_attempts" CHECK ("call_email"."attempts" between 0 and 8),
	CONSTRAINT "call_email_values" CHECK ("call_email"."audience" in ('client','owner') and "call_email"."kind" in ('booked','moved','cancelled') and char_length("call_email"."recipient_email") between 3 and 254),
	CONSTRAINT "call_email_lease" CHECK (("call_email"."status"='sending')=("call_email"."lease_token" is not null) and ("call_email"."status"='sending')=("call_email"."lease_until" is not null)),
	CONSTRAINT "call_email_state" CHECK (("call_email"."status" in ('pending','sending','accepted') and "call_email"."reason" is null) or ("call_email"."status"='cancelled' and coalesce("call_email"."reason",'') in ('superseded','deleted')) or ("call_email"."status"='needs_action' and coalesce("call_email"."reason",'') in ('configuration','provider-rejected','idempotency-expired','attempts-exhausted')))
);
--> statement-breakpoint
ALTER TABLE "call_email" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "call_hours" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"time_zone" text NOT NULL,
	"days" jsonb NOT NULL,
	"minutes" integer NOT NULL,
	"notice_hours" integer NOT NULL,
	"place" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "call_hours_values" CHECK (char_length("call_hours"."time_zone") between 2 and 64 and "call_hours"."minutes" between 15 and 60 and "call_hours"."notice_hours" between 1 and 48 and "call_hours"."revision">0 and char_length("call_hours"."place") between 1 and 300),
	CONSTRAINT "call_hours_days" CHECK (jsonb_typeof("call_hours"."days")='array' and jsonb_array_length("call_hours"."days")=7 and octet_length("call_hours"."days"::text)<=1024)
);
--> statement-breakpoint
ALTER TABLE "call_hours" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "client_call" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"capability_hash" text NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"place" text,
	"client_zone" text,
	"change" integer DEFAULT 0 NOT NULL,
	"cancelled_by" text,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_call_capability" UNIQUE("capability_hash"),
	CONSTRAINT "client_call_hash" CHECK ("client_call"."capability_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "client_call_state" CHECK (("client_call"."starts_at" is null and "client_call"."ends_at" is null and "client_call"."place" is null) or ("client_call"."starts_at" is not null and "client_call"."ends_at" is not null and "client_call"."ends_at">"client_call"."starts_at" and "client_call"."place" is not null and "client_call"."client_zone" is not null and "client_call"."cancelled_by" is null)),
	CONSTRAINT "client_call_values" CHECK ("client_call"."change">=0 and char_length("client_call"."place") between 1 and 300 and char_length("client_call"."client_zone") between 2 and 64 and "client_call"."cancelled_by" in ('client','owner'))
);
--> statement-breakpoint
ALTER TABLE "client_call" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "call_email" ADD CONSTRAINT "call_email_call_id_client_call_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."client_call"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_hours" ADD CONSTRAINT "call_hours_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "call_hours" ADD CONSTRAINT "call_hours_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_call" ADD CONSTRAINT "client_call_id_enquiry_reply_id_fk" FOREIGN KEY ("id") REFERENCES "public"."enquiry_reply"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "call_email_due_idx" ON "call_email" USING btree ("available_at") WHERE "call_email"."status" in ('pending','sending');--> statement-breakpoint
CREATE INDEX "client_call_booked_idx" ON "client_call" USING btree ("workspace_id","ends_at") WHERE "client_call"."ends_at" is not null;--> statement-breakpoint
CREATE POLICY "call_hours_read" ON "call_hours" AS PERMISSIVE FOR SELECT TO "snapform_runtime" USING ("call_hours"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "call_hours"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and true));--> statement-breakpoint
CREATE POLICY "call_hours_create" ON "call_hours" AS PERMISSIVE FOR INSERT TO "snapform_runtime" WITH CHECK ("call_hours"."workspace_id"::text=current_setting('snapform.workspace_id',true) and exists(select 1 from public.membership m where m.workspace_id="call_hours"."workspace_id" and m.user_id=current_setting('snapform.user_id',true) and m.role='owner') and "call_hours"."updated_by"=current_setting('snapform.user_id',true));--> statement-breakpoint
CREATE POLICY "call_hours_update" ON "call_hours" AS PERMISSIVE FOR UPDATE TO "snapform_runtime" USING ("call_hours"."workspace_id"::text=current_setting('snapform.workspace_id',true) and exists(select 1 from public.membership m where m.workspace_id="call_hours"."workspace_id" and m.user_id=current_setting('snapform.user_id',true) and m.role='owner')) WITH CHECK ("call_hours"."workspace_id"::text=current_setting('snapform.workspace_id',true) and exists(select 1 from public.membership m where m.workspace_id="call_hours"."workspace_id" and m.user_id=current_setting('snapform.user_id',true) and m.role='owner') and "call_hours"."updated_by"=current_setting('snapform.user_id',true));--> statement-breakpoint
CREATE POLICY "client_call_read" ON "client_call" AS PERMISSIVE FOR SELECT TO "snapform_runtime" USING ("client_call"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "client_call"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and true));
--> statement-breakpoint
REVOKE ALL ON TABLE public.call_hours,public.client_call,public.call_email FROM PUBLIC,snapform_runtime,snapform_jobs;
--> statement-breakpoint
GRANT SELECT,INSERT,UPDATE ON public.call_hours TO snapform_runtime;
--> statement-breakpoint
-- Every column but the hash, which only the functions below compare.
GRANT SELECT(id,workspace_id,session_id,starts_at,ends_at,place,client_zone,change,cancelled_by,expires_at,updated_at)
 ON public.client_call TO snapform_runtime;
--> statement-breakpoint
-- The first answered name question, as owner_email_summary reads it.
CREATE FUNCTION public.enquiry_name(definition jsonb,answers jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT left(btrim(answers->(q.block->>'id')->>'value'),200)
 FROM jsonb_path_query(definition,'$.pages[*].blocks[*] ? (@.type == "short-text")') WITH ORDINALITY q(block,position)
 WHERE q.block->>'label' ~* '\mname\M'
  AND q.block->>'label' !~* '\m(company|business|organi[sz]ation|agency|brand|project|product|team|school|store|shop|website|site|domain|file|event|app|pet)\M'
  AND answers->(q.block->>'id')->>'state'='value' AND jsonb_typeof(answers->(q.block->>'id')->'value')='string'
  AND btrim(answers->(q.block->>'id')->>'value')<>''
 ORDER BY q.position LIMIT 1
$$;
--> statement-breakpoint
-- Adds a choice of times to a reply that has not left yet, in the same
-- transaction that queues it. Repeating the same offer changes nothing.
CREATE FUNCTION public.offer_call(requested_workspace uuid,requested_reply uuid,requested_hash text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor text:=current_setting('snapform.user_id',true); item public.enquiry_reply;
BEGIN
 IF requested_workspace::text IS DISTINCT FROM current_setting('snapform.workspace_id',true)
  OR NOT EXISTS(SELECT 1 FROM public.membership m WHERE m.workspace_id=requested_workspace AND m.user_id=actor AND m.role IN('owner','editor')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO item FROM public.enquiry_reply e WHERE e.id=requested_reply AND e.workspace_id=requested_workspace AND e.created_by=actor FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'REPLY_CONFLICT'; END IF;
 IF EXISTS(SELECT 1 FROM public.client_call c WHERE c.id=item.id AND c.capability_hash=requested_hash) THEN RETURN; END IF;
 IF item.status<>'pending' OR item.attempts<>0 THEN RAISE EXCEPTION 'REPLY_CONFLICT'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.call_hours h WHERE h.workspace_id=requested_workspace AND jsonb_path_exists(h.days,'$[*] ? (@ != null)')) THEN RAISE EXCEPTION 'CALLS_UNAVAILABLE'; END IF;
 INSERT INTO public.client_call(id,workspace_id,session_id,capability_hash,expires_at)
 VALUES(item.id,item.workspace_id,item.session_id,requested_hash,now()+interval '30 days');
END $$;
--> statement-breakpoint
-- The call a link may open. A newer reply to the same enquiry replaces it.
CREATE FUNCTION public.live_client_call(requested_hash text)
RETURNS SETOF public.client_call LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT c.* FROM public.client_call c JOIN public.enquiry_reply e ON e.id=c.id
 WHERE c.capability_hash=requested_hash AND e.status<>'cancelled'
  AND (c.ends_at>now() OR (c.starts_at IS NULL AND c.expires_at>now()))
  AND NOT EXISTS(SELECT 1 FROM public.enquiry_reply n WHERE n.session_id=e.session_id AND n.status<>'cancelled' AND n.created_at>e.created_at)
  AND NOT public.pending_target_deletion(c.workspace_id,c.session_id)
$$;
--> statement-breakpoint
-- What the API needs to work out the open times. `busy` never leaves it.
CREATE FUNCTION public.read_client_call(requested_hash text)
RETURNS TABLE(id uuid,business text,form_title text,accent text,plan text,time_zone text,days jsonb,minutes integer,notice_hours integer,revision integer,
 change integer,starts_at timestamptz,ends_at timestamptz,place text,cancelled_by text,busy jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT c.id,w.name,left(coalesce(v.definition->>'title',''),120),v.definition->>'accent',
  (SELECT l.plan FROM public.workspace_plan_limits(c.workspace_id) l),h.time_zone,h.days,h.minutes,h.notice_hours,h.revision,
  c.change,c.starts_at,c.ends_at,c.place,c.cancelled_by,
  (SELECT coalesce(jsonb_agg(jsonb_build_object('startsAt',o.starts_at,'endsAt',o.ends_at)),'[]'::jsonb)
   FROM public.client_call o WHERE o.workspace_id=c.workspace_id AND o.id<>c.id AND o.ends_at>now())
 FROM public.live_client_call(requested_hash) c
 JOIN public.call_hours h ON h.workspace_id=c.workspace_id
 JOIN public.workspace w ON w.id=c.workspace_id
 JOIN public.response_session r ON r.id=c.session_id AND r.workspace_id=c.workspace_id
 JOIN public.form_version v ON v.workspace_id=r.workspace_id AND v.form_id=r.form_id AND v.id=r.version_id
$$;
--> statement-breakpoint
-- One email about the latest change. An older one that has not left is dropped,
-- and the wording follows what this person was last told: somebody who never
-- heard of a call is not told that it moved or was cancelled.
CREATE FUNCTION public.queue_call_email(requested_call uuid,requested_audience text)
RETURNS void LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $$
DECLARE item public.client_call; reply public.enquiry_reply; told public.call_email; recipient text; zone text;
BEGIN
 UPDATE public.call_email e SET status='cancelled',reason='superseded',updated_at=now()
  WHERE e.call_id=requested_call AND e.audience=requested_audience AND e.status='pending';
 SELECT * INTO item FROM public.client_call c WHERE c.id=requested_call;
 SELECT * INTO reply FROM public.enquiry_reply e WHERE e.id=requested_call;
 SELECT * INTO told FROM public.call_email e WHERE e.call_id=requested_call AND e.audience=requested_audience
  AND e.first_attempt_at IS NOT NULL ORDER BY e.change DESC LIMIT 1;
 IF item.starts_at IS NULL AND (told.id IS NULL OR told.kind='cancelled') THEN RETURN; END IF;
 IF requested_audience='client' THEN
  recipient:=reply.recipient_email; zone:=item.client_zone;
 ELSE
  SELECT u.email INTO recipient FROM public.membership m JOIN public."user" u ON u.id=m.user_id
   WHERE m.workspace_id=item.workspace_id AND u.email_verified AND (m.role='owner' OR (m.user_id=reply.created_by AND m.role='editor'))
   ORDER BY m.user_id=reply.created_by DESC,m.user_id LIMIT 1;
  SELECT h.time_zone INTO zone FROM public.call_hours h WHERE h.workspace_id=item.workspace_id;
 END IF;
 IF recipient IS NULL OR zone IS NULL THEN RETURN; END IF;
 INSERT INTO public.call_email(call_id,change,audience,kind,recipient_email,time_zone,starts_at,ends_at)
 VALUES(item.id,item.change,requested_audience,
  CASE WHEN item.starts_at IS NULL THEN 'cancelled' WHEN told.id IS NULL OR told.kind='cancelled' THEN 'booked' ELSE 'moved' END,
  recipient,zone,coalesce(item.starts_at,told.starts_at),coalesce(item.ends_at,told.ends_at));
END $$;
--> statement-breakpoint
-- Gives the time to one client. Bookings in a workspace take turns on its
-- hours, so an overlap is always seen and hours can't change underneath.
CREATE FUNCTION public.book_client_call(requested_hash text,requested_revision integer,requested_start timestamptz,requested_zone text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target uuid; hours public.call_hours; item public.client_call; requested_end timestamptz;
BEGIN
 SELECT c.workspace_id INTO target FROM public.live_client_call(requested_hash) c;
 IF NOT FOUND THEN RAISE EXCEPTION 'CALL_NOT_FOUND'; END IF;
 SELECT * INTO hours FROM public.call_hours h WHERE h.workspace_id=target FOR UPDATE;
 PERFORM 1 FROM public.client_call c WHERE c.capability_hash=requested_hash FOR UPDATE;
 -- Read again: another tab may have changed it while this one waited.
 SELECT * INTO item FROM public.live_client_call(requested_hash);
 IF NOT FOUND THEN RAISE EXCEPTION 'CALL_NOT_FOUND'; END IF;
 IF item.starts_at=requested_start THEN RETURN item.id; END IF;
 IF item.starts_at<=now() THEN RAISE EXCEPTION 'CALL_STARTED'; END IF;
 IF item.change>=10 THEN RAISE EXCEPTION 'TOO_MANY_CHANGES'; END IF;
 requested_end:=requested_start+make_interval(mins=>hours.minutes);
 IF hours.revision IS DISTINCT FROM requested_revision OR requested_start<=now() OR requested_start>now()+interval '15 days'
  OR EXISTS(SELECT 1 FROM public.client_call c WHERE c.workspace_id=target AND c.id<>item.id
   AND c.starts_at<requested_end AND c.ends_at>requested_start) THEN RAISE EXCEPTION 'TIME_TAKEN'; END IF;
 UPDATE public.client_call c SET starts_at=requested_start,ends_at=requested_end,place=hours.place,client_zone=requested_zone,
  change=c.change+1,cancelled_by=NULL,updated_at=now() WHERE c.id=item.id;
 PERFORM public.queue_call_email(item.id,'client');
 PERFORM public.queue_call_email(item.id,'owner');
 RETURN item.id;
END $$;
--> statement-breakpoint
-- Frees the time and tells the other side. The one who cancelled already knows.
CREATE FUNCTION public.end_client_call(requested_call uuid,who text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $$
DECLARE item public.client_call;
BEGIN
 SELECT * INTO item FROM public.client_call c WHERE c.id=requested_call FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CALL_NOT_FOUND'; END IF;
 IF item.starts_at IS NULL THEN RETURN item.id; END IF;
 IF item.starts_at<=now() THEN RAISE EXCEPTION 'CALL_STARTED'; END IF;
 UPDATE public.client_call c SET starts_at=NULL,ends_at=NULL,place=NULL,change=c.change+1,cancelled_by=who,updated_at=now() WHERE c.id=item.id;
 UPDATE public.call_email e SET status='cancelled',reason='superseded',updated_at=now() WHERE e.call_id=item.id AND e.audience=who AND e.status='pending';
 PERFORM public.queue_call_email(item.id,CASE who WHEN 'client' THEN 'owner' ELSE 'client' END);
 RETURN item.id;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.cancel_client_call(requested_hash text)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target uuid;
BEGIN
 SELECT c.id INTO target FROM public.live_client_call(requested_hash) c;
 IF NOT FOUND THEN RAISE EXCEPTION 'CALL_NOT_FOUND'; END IF;
 RETURN public.end_client_call(target,'client');
END $$;
--> statement-breakpoint
CREATE FUNCTION public.cancel_workspace_call(requested_workspace uuid,requested_response uuid,requested_call uuid)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor text:=current_setting('snapform.user_id',true);
BEGIN
 IF requested_workspace::text IS DISTINCT FROM current_setting('snapform.workspace_id',true)
  OR NOT EXISTS(SELECT 1 FROM public.membership m WHERE m.workspace_id=requested_workspace AND m.user_id=actor AND m.role IN('owner','editor')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.client_call c WHERE c.id=requested_call AND c.workspace_id=requested_workspace AND c.session_id=requested_response)
  OR public.pending_target_deletion(requested_workspace,requested_response) THEN RAISE EXCEPTION 'CALL_NOT_FOUND'; END IF;
 RETURN public.end_client_call(requested_call,'owner');
END $$;
--> statement-breakpoint
CREATE FUNCTION public.claim_call_emails(requested_limit integer,requested_call uuid DEFAULT NULL)
RETURNS TABLE(id uuid,lease_token uuid,recipient text,first_attempt_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item record; stop_reason text;
BEGIN
 IF requested_limit IS NULL OR requested_limit NOT BETWEEN 1 AND 5 THEN RETURN; END IF;
 FOR item IN SELECT e.* FROM public.call_email e
  WHERE (e.status='pending' OR (e.status='sending' AND e.lease_until<=now()))
   AND e.available_at<=now() AND (requested_call IS NULL OR e.call_id=requested_call)
  ORDER BY e.available_at,e.id LIMIT requested_limit FOR UPDATE OF e SKIP LOCKED
 LOOP
  stop_reason:=CASE WHEN item.first_attempt_at<=now()-interval '23 hours' THEN 'idempotency-expired'
   WHEN item.attempts>=8 THEN 'attempts-exhausted' ELSE NULL END;
  IF stop_reason IS NOT NULL THEN
   UPDATE public.call_email e SET status='needs_action',reason=stop_reason,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE e.id=item.id;
  ELSE
   RETURN QUERY UPDATE public.call_email e SET status='sending',attempts=e.attempts+1,
    first_attempt_at=coalesce(e.first_attempt_at,now()),lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes',updated_at=now()
    WHERE e.id=item.id RETURNING e.id,e.lease_token,e.recipient_email,e.first_attempt_at;
  END IF;
 END LOOP;
END $$;
--> statement-breakpoint
-- The last check before the provider call, and the only way Jobs reads a call.
CREATE FUNCTION public.prepare_call_email(requested_id uuid,requested_token uuid)
RETURNS TABLE(call_id uuid,capability_hash text,workspace_id uuid,audience text,kind text,change integer,starts_at timestamptz,ends_at timestamptz,
 time_zone text,other_zone text,place text,business text,form_title text,client_name text,client_email text,sender_email text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target_workspace uuid; item public.call_email; target public.client_call; problem text;
BEGIN
 SELECT c.workspace_id INTO target_workspace FROM public.call_email e JOIN public.client_call c ON c.id=e.call_id WHERE e.id=requested_id;
 IF NOT FOUND THEN RETURN; END IF;
 -- Same lock order as deletion; never held across provider HTTP.
 PERFORM 1 FROM public.workspace w WHERE w.id=target_workspace FOR UPDATE;
 SELECT * INTO item FROM public.call_email e WHERE e.id=requested_id AND e.status='sending'
  AND e.lease_token=requested_token AND e.lease_until>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO target FROM public.client_call c WHERE c.id=item.call_id;
 problem:=CASE
  WHEN public.pending_target_deletion(target.workspace_id,target.session_id) THEN 'deleted'
  WHEN target.change<>item.change THEN 'superseded'
  WHEN item.first_attempt_at<=clock_timestamp()-interval '23 hours' THEN 'idempotency-expired'
  ELSE NULL END;
 IF problem IS NOT NULL THEN
  UPDATE public.call_email e SET status=CASE WHEN problem='idempotency-expired' THEN 'needs_action' ELSE 'cancelled' END,
   reason=problem,lease_token=NULL,lease_until=NULL,updated_at=clock_timestamp() WHERE e.id=item.id;
  RETURN;
 END IF;
 RETURN QUERY SELECT target.id,target.capability_hash,target.workspace_id,item.audience,item.kind,item.change,item.starts_at,item.ends_at,
  item.time_zone,CASE item.audience WHEN 'client' THEN h.time_zone ELSE target.client_zone END,target.place,w.name,left(coalesce(v.definition->>'title',''),120),public.enquiry_name(v.definition,r.answers),
  reply.recipient_email,u.email
 FROM public.enquiry_reply reply
 JOIN public.response_session r ON r.id=reply.session_id AND r.workspace_id=reply.workspace_id
 JOIN public.form_version v ON v.workspace_id=r.workspace_id AND v.form_id=r.form_id AND v.id=r.version_id
 JOIN public.workspace w ON w.id=reply.workspace_id
 JOIN public.call_hours h ON h.workspace_id=reply.workspace_id
 JOIN public."user" u ON u.id=reply.created_by
 WHERE reply.id=target.id;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.record_call_email(requested_id uuid,requested_token uuid,outcome text,provider uuid,problem text,retry_seconds integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF COALESCE(((outcome='accepted' AND provider IS NOT NULL AND problem IS NULL)
  OR (outcome='retry' AND provider IS NULL AND problem IS NOT DISTINCT FROM 'provider-unavailable' AND retry_seconds BETWEEN 60 AND 3600)
  OR (outcome='needs_action' AND provider IS NULL AND coalesce(problem,'') IN('configuration','provider-rejected','idempotency-expired')))
  ,false) IS NOT TRUE THEN RETURN false; END IF;
 UPDATE public.call_email e SET
  status=CASE WHEN outcome='retry' THEN CASE WHEN e.attempts>=8 THEN 'needs_action' ELSE 'pending' END ELSE outcome END,
  reason=CASE WHEN outcome='retry' AND e.attempts>=8 THEN 'attempts-exhausted' WHEN outcome='needs_action' THEN problem ELSE NULL END,
  provider_id=CASE WHEN outcome='accepted' THEN provider ELSE e.provider_id END,
  available_at=CASE WHEN outcome='retry' THEN now()+make_interval(secs=>retry_seconds) ELSE e.available_at END,
  lease_token=NULL,lease_until=NULL,updated_at=now()
 WHERE e.id=requested_id AND e.lease_token=requested_token AND e.lease_until>now() AND e.status='sending';
 RETURN FOUND;
END $$;
--> statement-breakpoint
-- A reply's link, for the email that carries it. Null when it offers no times.
CREATE FUNCTION public.reply_call_hash(requested_id uuid,requested_token uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT c.capability_hash FROM public.client_call c JOIN public.enquiry_reply e ON e.id=c.id
 WHERE e.id=requested_id AND e.status='sending' AND e.lease_token=requested_token
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.enquiry_name(jsonb,jsonb),public.offer_call(uuid,uuid,text),public.live_client_call(text),public.read_client_call(text),
 public.queue_call_email(uuid,text),public.book_client_call(text,integer,timestamptz,text),public.end_client_call(uuid,text),public.cancel_client_call(text),
 public.cancel_workspace_call(uuid,uuid,uuid),public.claim_call_emails(integer,uuid),public.prepare_call_email(uuid,uuid),
 public.record_call_email(uuid,uuid,text,uuid,text,integer),public.reply_call_hash(uuid,uuid)
 FROM PUBLIC,snapform_runtime,snapform_jobs;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.offer_call(uuid,uuid,text),public.read_client_call(text),public.book_client_call(text,integer,timestamptz,text),
 public.cancel_client_call(text),public.cancel_workspace_call(uuid,uuid,uuid) TO snapform_runtime;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.claim_call_emails(integer,uuid),public.prepare_call_email(uuid,uuid),
 public.record_call_email(uuid,uuid,text,uuid,text,integer),public.reply_call_hash(uuid,uuid) TO snapform_jobs;
