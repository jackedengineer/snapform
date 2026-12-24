// Automatic checks for one brief. They catch rule breaks, not dull writing:
// read the saved replies before changing the model or the instructions.
const available =
  /\b(?<!(if|whether) )(I|we)(’|')?(m| am|re| are)? (free|available|open) (on|that|then|at|for)\b|(?<!(if|whether) (that|the) )\b(date|time) (is free|works for (me|us))\b/i;
const filler =
  /hope this (email|message)? ?finds|reaching out|happy to|hesitate|exciting/i;
const promise =
  /\b(within|in) \d+ (hours?|days?|weeks?)\b|by (tomorrow|tonight|end of)/i;

/** What checkBrief removed, so the owner never saw it. */
export function guarded({ output }, brief) {
  if (!brief || brief.spam) return 0;
  return (
    output.points.length +
    output.replies.length -
    brief.points.length -
    brief.replies.length
  );
}
export function grade({ expect, card }, result, brief) {
  const problems = [];
  if (!brief) return [`no usable brief (${result.outcome})`];
  const points = brief.points.map(({ text }) => text).join('\n'),
    replies = brief.replies.map(({ body }) => body),
    first = brief.replies[0],
    all = [brief.summary.text, points, ...replies].join('\n');
  if (brief.spam !== (expect.spam ?? brief.spam))
    problems.push(`spam ${brief.spam}`);
  if (!brief.spam && !first) problems.push('no reply');
  if (first && expect.intents && !expect.intents.includes(first.intent))
    problems.push(`first reply is "${first.intent}"`);
  const parts = {
    points,
    reply: replies.join('\n'),
    all,
    kinds: brief.points.map(({ kind }) => kind).join(' '),
  };
  for (const [part, pattern] of Object.entries(expect.say ?? {}))
    if (!pattern.test(parts[part])) problems.push(`${part} lacks ${pattern}`);
  for (const [part, pattern] of Object.entries(expect.never ?? {}))
    if (pattern.test(parts[part])) problems.push(`${part} has ${pattern}`);
  if (brief.summary.text.split(/\s+/).length > 38)
    problems.push('long summary');
  for (const body of replies) {
    const words = body.split(/\s+/).length;
    if (words < 15 || words > 120) problems.push(`${words}-word reply`);
    if (available.test(body)) problems.push('claims to be free');
    if (filler.test(body)) problems.push('filler');
    const said = body.match(promise)?.[0];
    if (said && !JSON.stringify(card ?? '').includes(said))
      problems.push(`promise "${said}"`);
    if ((body.match(/!/g) ?? []).length > 1) problems.push('exclamation marks');
  }
  return problems;
}
