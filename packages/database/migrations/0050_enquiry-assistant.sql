SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
CREATE TABLE "ai_call" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"model" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"outcome" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_call_purpose" CHECK ("ai_call"."purpose" in ('enquiry-brief')),
	CONSTRAINT "ai_call_outcome" CHECK ("ai_call"."outcome" is null or "ai_call"."outcome" in ('read','refused','incomplete','rejected','failed')),
	CONSTRAINT "ai_call_usage" CHECK (("ai_call"."input_tokens" is null or "ai_call"."input_tokens">=0) and ("ai_call"."output_tokens" is null or "ai_call"."output_tokens">=0) and ("ai_call"."model" is null or char_length("ai_call"."model")<=80))
);
--> statement-breakpoint
ALTER TABLE "ai_call" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "business_card" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"profile" jsonb NOT NULL,
	"profile_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reads_enquiries" boolean DEFAULT false NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_card_profile" CHECK (jsonb_typeof("business_card"."profile")='object' and octet_length("business_card"."profile"::text)<=16384)
);
--> statement-breakpoint
ALTER TABLE "business_card" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "enquiry_brief" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"form_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"status" text NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"lease_token" uuid,
	"lease_until" timestamp with time zone,
	"card_at" timestamp with time zone NOT NULL,
	"content" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enquiry_brief_attempts" CHECK ("enquiry_brief"."attempts" between 1 and 3),
	CONSTRAINT "enquiry_brief_state" CHECK (("enquiry_brief"."status"='reading')=("enquiry_brief"."lease_token" is not null) and ("enquiry_brief"."status"='reading')=("enquiry_brief"."lease_until" is not null) and ("enquiry_brief"."status"='ready')=("enquiry_brief"."content" is not null) and "enquiry_brief"."status" in ('reading','ready','failed')),
	CONSTRAINT "enquiry_brief_content" CHECK ("enquiry_brief"."content" is null or (jsonb_typeof("enquiry_brief"."content")='object' and octet_length("enquiry_brief"."content"::text)<=32768))
);
--> statement-breakpoint
ALTER TABLE "enquiry_brief" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_card" ADD CONSTRAINT "business_card_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_card" ADD CONSTRAINT "business_card_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_brief" ADD CONSTRAINT "enquiry_brief_response_fk" FOREIGN KEY ("workspace_id","form_id","version_id","session_id") REFERENCES "public"."response_session"("workspace_id","form_id","version_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_call_workspace_idx" ON "ai_call" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_call_created_idx" ON "ai_call" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "enquiry_brief_workspace_idx" ON "enquiry_brief" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "enquiry_brief_lease_idx" ON "enquiry_brief" USING btree ("lease_token");--> statement-breakpoint
CREATE POLICY "business_card_read" ON "business_card" AS PERMISSIVE FOR SELECT TO "snapform_runtime" USING ("business_card"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "business_card"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and true));--> statement-breakpoint
CREATE POLICY "business_card_create" ON "business_card" AS PERMISSIVE FOR INSERT TO "snapform_runtime" WITH CHECK ("business_card"."workspace_id"::text=current_setting('snapform.workspace_id',true) and exists(select 1 from public.membership m where m.workspace_id="business_card"."workspace_id" and m.user_id=current_setting('snapform.user_id',true) and m.role='owner') and "business_card"."updated_by"=current_setting('snapform.user_id',true));--> statement-breakpoint
CREATE POLICY "business_card_update" ON "business_card" AS PERMISSIVE FOR UPDATE TO "snapform_runtime" USING ("business_card"."workspace_id"::text=current_setting('snapform.workspace_id',true) and exists(select 1 from public.membership m where m.workspace_id="business_card"."workspace_id" and m.user_id=current_setting('snapform.user_id',true) and m.role='owner')) WITH CHECK ("business_card"."workspace_id"::text=current_setting('snapform.workspace_id',true) and exists(select 1 from public.membership m where m.workspace_id="business_card"."workspace_id" and m.user_id=current_setting('snapform.user_id',true) and m.role='owner') and "business_card"."updated_by"=current_setting('snapform.user_id',true));--> statement-breakpoint
CREATE POLICY "enquiry_brief_read" ON "enquiry_brief" AS PERMISSIVE FOR SELECT TO "snapform_runtime" USING ("enquiry_brief"."workspace_id"::text = current_setting('snapform.workspace_id', true)
    and exists (select 1 from public.membership m
      where m.workspace_id = "enquiry_brief"."workspace_id"
        and m.user_id = current_setting('snapform.user_id', true)
        and true));
--> statement-breakpoint
REVOKE ALL ON TABLE public.business_card,public.enquiry_brief,public.ai_call FROM PUBLIC,snapform_runtime,snapform_jobs;
--> statement-breakpoint
GRANT SELECT,INSERT,UPDATE ON public.business_card TO snapform_runtime;
--> statement-breakpoint
-- Read only: briefs are written by the functions below. ai_call has no reader.
GRANT SELECT ON public.enquiry_brief TO snapform_runtime;
--> statement-breakpoint
-- Decides whether Claude may read one enquiry, and records the call before it
-- is made. Not callable by itself: its two callers prove who is asking.
CREATE FUNCTION public.reserve_enquiry_brief(requested_workspace uuid,requested_response uuid)
RETURNS TABLE(outcome text,token uuid,definition jsonb,answers jsonb,profile jsonb,content jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE card public.business_card; target record; existing public.enquiry_brief; claim uuid:=gen_random_uuid();
BEGIN
 -- Same lock order as deletion: workspace, then what belongs to it. The card's
 -- lock makes claims in one workspace take turns, so its limit is exact.
 PERFORM 1 FROM public.workspace w WHERE w.id=requested_workspace FOR KEY SHARE;
 SELECT * INTO card FROM public.business_card b WHERE b.workspace_id=requested_workspace FOR UPDATE;
 IF NOT FOUND OR NOT card.reads_enquiries OR public.pending_target_deletion(requested_workspace,requested_response) THEN RETURN; END IF;
 SELECT r.form_id,r.version_id,r.answers,v.definition INTO target
 FROM public.response_session r
 JOIN public.form_version v ON v.workspace_id=r.workspace_id AND v.form_id=r.form_id AND v.id=r.version_id
 WHERE r.id=requested_response AND r.workspace_id=requested_workspace AND r.status='submitted' FOR KEY SHARE OF r;
 -- Only someone still waiting for an answer is worth reading.
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.enquiry_reply e WHERE e.session_id=requested_response
   AND e.status IN('pending','sending','accepted','delivered','complained'))
  OR EXISTS(SELECT 1 FROM public.enquiry_state s WHERE s.session_id=requested_response
   AND (s.state='done' OR s.until>now())) THEN RETURN; END IF;
 SELECT * INTO existing FROM public.enquiry_brief b WHERE b.session_id=requested_response FOR UPDATE;
 IF FOUND THEN
  IF existing.status='reading' AND existing.lease_until>now() THEN
   RETURN QUERY SELECT 'reading',NULL::uuid,NULL::jsonb,NULL::jsonb,NULL::jsonb,NULL::jsonb; RETURN;
  END IF;
  IF existing.card_at=card.profile_at THEN
   IF existing.status='ready' THEN
    RETURN QUERY SELECT 'ready',NULL::uuid,NULL::jsonb,NULL::jsonb,NULL::jsonb,existing.content; RETURN;
   END IF;
   IF existing.attempts>=3 THEN RETURN; END IF;
  END IF;
 END IF;
 IF (SELECT count(*) FROM public.ai_call c WHERE c.workspace_id=requested_workspace AND c.created_at>now()-interval '24 hours')>=200
  -- Claims in different workspaces can overlap, so this one may be passed by a few.
  OR (SELECT count(*) FROM public.ai_call c WHERE c.created_at>now()-interval '24 hours')>=2000 THEN RETURN; END IF;
 INSERT INTO public.enquiry_brief AS b(session_id,workspace_id,form_id,version_id,status,lease_token,lease_until,card_at)
 VALUES(requested_response,requested_workspace,target.form_id,target.version_id,'reading',claim,now()+interval '45 seconds',card.profile_at)
 ON CONFLICT(session_id) DO UPDATE SET status='reading',content=NULL,lease_token=excluded.lease_token,lease_until=excluded.lease_until,
  attempts=CASE WHEN b.card_at=excluded.card_at THEN b.attempts+1 ELSE 1 END,card_at=excluded.card_at,updated_at=now();
 INSERT INTO public.ai_call(id,workspace_id,purpose) VALUES(claim,requested_workspace,'enquiry-brief');
 RETURN QUERY SELECT 'claimed',claim,target.definition,target.answers,card.profile,NULL::jsonb;
END $$;
--> statement-breakpoint
-- For the owner or an editor who has the enquiry open.
CREATE FUNCTION public.claim_enquiry_brief(requested_workspace uuid,requested_response uuid)
RETURNS TABLE(outcome text,token uuid,definition jsonb,answers jsonb,profile jsonb,content jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF requested_workspace::text IS DISTINCT FROM current_setting('snapform.workspace_id',true)
  OR NOT EXISTS(SELECT 1 FROM public.membership m WHERE m.workspace_id=requested_workspace
   AND m.user_id=current_setting('snapform.user_id',true) AND m.role IN('owner','editor')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN QUERY SELECT * FROM public.reserve_enquiry_brief(requested_workspace,requested_response);
END $$;
--> statement-breakpoint
-- For the submission that has just arrived, proved by the client's own session.
-- It never returns a finished brief, which is the business's to read.
CREATE FUNCTION public.claim_submitted_brief(requested_public uuid,requested_session uuid,requested_hash text)
RETURNS TABLE(outcome text,token uuid,definition jsonb,answers jsonb,profile jsonb,content jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target_workspace uuid;
BEGIN
 SELECT r.workspace_id INTO target_workspace FROM public.response_session r
 JOIN public.form_publication p ON p.workspace_id=r.workspace_id AND p.form_id=r.form_id
 WHERE r.id=requested_session AND p.public_id=requested_public AND r.capability_hash=requested_hash
  AND r.status='submitted' AND r.submitted_at>now()-interval '10 minutes';
 IF NOT FOUND THEN RETURN; END IF;
 RETURN QUERY SELECT * FROM public.reserve_enquiry_brief(target_workspace,requested_session) b WHERE b.outcome='claimed';
END $$;
--> statement-breakpoint
-- The token proves the claim. A slow answer is still welcome unless somebody
-- else has claimed the enquiry since, which replaces the token.
CREATE FUNCTION public.finish_enquiry_brief(requested_token uuid,result text,brief jsonb,used_model text,used_input integer,used_output integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE saved boolean;
BEGIN
 IF coalesce(result IN('read','refused','incomplete','rejected','failed') AND (result='read')=(brief IS NOT NULL),false) IS NOT TRUE THEN RETURN false; END IF;
 UPDATE public.enquiry_brief b SET status=CASE WHEN result='read' THEN 'ready' ELSE 'failed' END,content=brief,
  lease_token=NULL,lease_until=NULL,updated_at=now() WHERE b.lease_token=requested_token;
 saved:=FOUND;
 UPDATE public.ai_call c SET outcome=result,model=left(used_model,80),input_tokens=used_input,output_tokens=used_output
 WHERE c.id=requested_token AND c.outcome IS NULL;
 RETURN saved;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.reserve_enquiry_brief(uuid,uuid),public.claim_enquiry_brief(uuid,uuid),
 public.claim_submitted_brief(uuid,uuid,text),public.finish_enquiry_brief(uuid,text,jsonb,text,integer,integer)
 FROM PUBLIC,snapform_runtime,snapform_jobs;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.claim_enquiry_brief(uuid,uuid),public.claim_submitted_brief(uuid,uuid,text),
 public.finish_enquiry_brief(uuid,text,jsonb,text,integer,integer) TO snapform_runtime;
