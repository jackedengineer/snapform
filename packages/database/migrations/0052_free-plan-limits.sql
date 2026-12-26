SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
-- 0052: Free allows 5 live forms and 1,000 submitted responses a month (was 3
-- and 100). Pro is unchanged. The numbers mirror packages/contracts/src/plans.ts.
-- Replacing the function keeps its owner and grants; who counts as Pro is as in 0047.
CREATE OR REPLACE FUNCTION public.workspace_plan_limits(requested_workspace uuid)
RETURNS TABLE(plan text,live_forms integer,monthly_responses integer,seats integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT e.plan,CASE e.plan WHEN 'pro' THEN NULL ELSE 5 END,CASE e.plan WHEN 'pro' THEN 2000 ELSE 1000 END,
  CASE e.plan WHEN 'pro' THEN 3 ELSE 1 END
 FROM (SELECT CASE WHEN EXISTS(SELECT 1 FROM public.workspace_plan p WHERE p.workspace_id=requested_workspace
  AND p.plan='pro' AND p.status<>'halted' AND (p.current_period_end>now()
   OR (p.status='pending' AND p.current_period_end>now()-interval '30 days'))) THEN 'pro' ELSE 'free' END AS plan) e
$$;
