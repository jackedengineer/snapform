SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "ai_call" DROP CONSTRAINT "ai_call_purpose";--> statement-breakpoint
ALTER TABLE "ai_call" DROP CONSTRAINT "ai_call_outcome";--> statement-breakpoint
ALTER TABLE "ai_call" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_call_person_idx" ON "ai_call" USING btree ("created_by","created_at") WHERE "ai_call"."created_by" is not null;--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_purpose" CHECK ("ai_call"."purpose" in ('enquiry-brief','form-build'));--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_outcome" CHECK ("ai_call"."outcome" is null or "ai_call"."outcome" in ('read','built','refused','incomplete','rejected','failed'));
--> statement-breakpoint
-- 0055: building or changing a form with Claude is counted before the call, as
-- readings are. In any 24 hours a Free workspace gets 30 builds, a Pro one 150,
-- one person 60 across every workspace they belong to, and the whole site 1,500.
-- A claim is counted whether or not its answer arrives. The caller is already
-- inside scope_workspace for a write, which holds the workspace's lock, so the
-- workspace's count is exact; the person's and the site's may be passed by a few.
CREATE FUNCTION public.claim_form_build(requested_workspace uuid)
RETURNS TABLE(outcome text,token uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor text:=current_setting('snapform.user_id',true); claim uuid:=gen_random_uuid(); since timestamptz:=now()-interval '24 hours'; allowed integer:=150;
BEGIN
 IF requested_workspace::text IS DISTINCT FROM current_setting('snapform.workspace_id',true)
  OR NOT EXISTS(SELECT 1 FROM public.membership m WHERE m.workspace_id=requested_workspace
   AND m.user_id=actor AND m.role IN('owner','editor')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 -- Worked out first: a THEN inside the test below would end it early.
 IF (SELECT l.plan FROM public.workspace_plan_limits(requested_workspace) l)='free' THEN allowed:=30; END IF;
 IF (SELECT count(*) FROM public.ai_call c WHERE c.workspace_id=requested_workspace AND c.purpose='form-build' AND c.created_at>since)>=allowed
  OR (SELECT count(*) FROM public.ai_call c WHERE c.created_by=actor AND c.purpose='form-build' AND c.created_at>since)>=60
  OR (SELECT count(*) FROM public.ai_call c WHERE c.purpose='form-build' AND c.created_at>since)>=1500 THEN
  RETURN QUERY SELECT 'limit',NULL::uuid; RETURN;
 END IF;
 INSERT INTO public.ai_call(id,workspace_id,purpose,created_by) VALUES(claim,requested_workspace,'form-build',actor);
 RETURN QUERY SELECT 'claimed',claim;
END $$;
--> statement-breakpoint
-- What the build used, once. The claim's id is its only key, known to the request that made it.
CREATE FUNCTION public.finish_form_build(requested_token uuid,result text,used_model text,used_input integer,used_output integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF coalesce(result IN('built','refused','incomplete','rejected','failed'),false) IS NOT TRUE THEN RETURN false; END IF;
 UPDATE public.ai_call c SET outcome=result,model=left(used_model,80),input_tokens=used_input,output_tokens=used_output
 WHERE c.id=requested_token AND c.purpose='form-build' AND c.outcome IS NULL;
 RETURN FOUND;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.claim_form_build(uuid),public.finish_form_build(uuid,text,text,integer,integer)
 FROM PUBLIC,snapform_runtime,snapform_jobs;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.claim_form_build(uuid),public.finish_form_build(uuid,text,text,integer,integer) TO snapform_runtime;
--> statement-breakpoint
-- Readings keep their own limits: builds in ai_call no longer count toward the
-- 200 a workspace and 2,000 the site may read in 24 hours. Otherwise as in 0053;
-- replacing the function keeps its owner and grants.
CREATE OR REPLACE FUNCTION public.reserve_enquiry_brief(requested_workspace uuid,requested_response uuid)
RETURNS TABLE(outcome text,token uuid,definition jsonb,answers jsonb,profile jsonb,content jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE card public.business_card; target record; existing public.enquiry_brief; claim uuid:=gen_random_uuid(); fresh boolean;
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
 fresh:=NOT FOUND;
 IF NOT fresh THEN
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
 -- Free reads 20 enquiries a calendar month (plans.ts). One already begun is
 -- never counted, or refused, again.
 IF fresh AND (SELECT l.plan FROM public.workspace_plan_limits(requested_workspace) l)='free'
  AND coalesce((SELECT u.briefs_used FROM public.workspace_response_usage u WHERE u.workspace_id=requested_workspace
   AND u.period_start=public.usage_period_start()),0)>=20 THEN
  RETURN QUERY SELECT 'limit',NULL::uuid,NULL::jsonb,NULL::jsonb,NULL::jsonb,NULL::jsonb; RETURN;
 END IF;
 IF (SELECT count(*) FROM public.ai_call c WHERE c.workspace_id=requested_workspace AND c.purpose='enquiry-brief' AND c.created_at>now()-interval '24 hours')>=200
  -- Claims in different workspaces can overlap, so this one may be passed by a few.
  OR (SELECT count(*) FROM public.ai_call c WHERE c.purpose='enquiry-brief' AND c.created_at>now()-interval '24 hours')>=2000 THEN RETURN; END IF;
 INSERT INTO public.enquiry_brief AS b(session_id,workspace_id,form_id,version_id,status,lease_token,lease_until,card_at)
 VALUES(requested_response,requested_workspace,target.form_id,target.version_id,'reading',claim,now()+interval '45 seconds',card.profile_at)
 ON CONFLICT(session_id) DO UPDATE SET status='reading',content=NULL,lease_token=excluded.lease_token,lease_until=excluded.lease_until,
  attempts=CASE WHEN b.card_at=excluded.card_at THEN b.attempts+1 ELSE 1 END,card_at=excluded.card_at,updated_at=now();
 IF fresh THEN
  INSERT INTO public.workspace_response_usage AS u(workspace_id,period_start,briefs_used)
  VALUES(requested_workspace,public.usage_period_start(),1)
  ON CONFLICT(workspace_id,period_start) DO UPDATE SET briefs_used=u.briefs_used+1,updated_at=now();
 END IF;
 INSERT INTO public.ai_call(id,workspace_id,purpose) VALUES(claim,requested_workspace,'enquiry-brief');
 RETURN QUERY SELECT 'claimed',claim,target.definition,target.answers,card.profile,NULL::jsonb;
END $$;
