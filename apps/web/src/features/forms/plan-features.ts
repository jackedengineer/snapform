// Reads one plan flag from the billing API, so the editor does not load the
// billing schemas. The API alone decides the plan.
function planFlag(value: unknown, name: string) {
  const flag = (
    value as { billing?: { features?: Record<string, unknown> } } | null
  )?.billing?.features?.[name];
  if (typeof flag !== 'boolean') throw Error('Invalid billing response');
  return flag;
}
export const uploadsAllowed = (value: unknown) => planFlag(value, 'uploads');
export const badgeRequired = (value: unknown) =>
  planFlag(value, 'badgeRequired');
