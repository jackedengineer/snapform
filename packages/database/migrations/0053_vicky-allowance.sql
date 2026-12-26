SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "workspace_response_usage" ADD COLUMN "briefs_used" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workspace_response_usage" ADD CONSTRAINT "workspace_response_usage_briefs" CHECK ("workspace_response_usage"."briefs_used" >= 0);
--> statement-breakpoint
-- 0053: Vicky reads 20 enquiries a calendar month on Free and every one on Pro.
-- The month is the one responses use (usage_period_start). The count goes up
-- when an enquiry is first claimed and never comes back, so deleting an enquiry
-- does not return a reading. At the limit the claim answers 'limit', which only
-- the signed-in claim passes on; a new submission's claim keeps 'claimed' alone.
-- Replacing the function keeps its owner and grants; the rest is as in 0050.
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
 IF (SELECT count(*) FROM public.ai_call c WHERE c.workspace_id=requested_workspace AND c.created_at>now()-interval '24 hours')>=200
  -- Claims in different workspaces can overlap, so this one may be passed by a few.
  OR (SELECT count(*) FROM public.ai_call c WHERE c.created_at>now()-interval '24 hours')>=2000 THEN RETURN; END IF;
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
