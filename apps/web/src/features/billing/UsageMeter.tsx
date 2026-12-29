import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { BillingSummary } from '@snapform/contracts/billing';
import { useAccountUser } from '../auth/AccountLayout';
import { billingQueryKey, fetchBilling } from './api';
import { limitNotice, planLine, upgradeOpen, usageLine } from './usage';
import './billing.css';

export function useBilling(workspaceId: string) {
  const user = useAccountUser();
  return useQuery({
    queryKey: billingQueryKey(user.id, workspaceId),
    queryFn: ({ signal }) => fetchBilling(workspaceId, signal),
  });
}
export function Usage({
  billing,
  workspaceId,
}: {
  billing: BillingSummary;
  workspaceId?: string;
}) {
  const notice = limitNotice(billing);
  return (
    <>
      <div className="usage-row">
        <p>{usageLine(billing)}</p>
        {workspaceId && (
          <Link to="/workspaces/$workspaceId/billing" params={{ workspaceId }}>
            {billing.plan === 'free' ? 'Upgrade' : 'Plan and billing'}
          </Link>
        )}
      </div>
      <meter
        min={0}
        max={billing.responseLimit}
        high={billing.responseLimit * 0.8}
        value={billing.responsesUsed}
        aria-label="Responses used this month"
      />
      {notice && (
        <p role="status" className="usage-notice">
          {notice}
        </p>
      )}
    </>
  );
}
/** Speaks on the forms page only when a plan limit is holding forms back. */
export function LimitNotice({ workspaceId }: { workspaceId: string }) {
  const { data } = useBilling(workspaceId),
    notice = data && limitNotice(data);
  return notice ? (
    <p role="status" className="deletion-status">
      {notice}{' '}
      <Link to="/workspaces/$workspaceId/billing" params={{ workspaceId }}>
        Plan and billing
      </Link>
    </p>
  ) : null;
}
/** Free usage at the foot of the forms page, with the way to Pro for its owner. */
export function PlanLine({ workspaceId }: { workspaceId: string }) {
  const { data } = useBilling(workspaceId),
    line = data && planLine(data);
  return line ? (
    <p className="usage-note plan-line">
      {line}
      {upgradeOpen(data) && (
        <>
          {' · '}
          <Link to="/workspaces/$workspaceId/billing" params={{ workspaceId }}>
            Upgrade
          </Link>
        </>
      )}
    </p>
  ) : null;
}
