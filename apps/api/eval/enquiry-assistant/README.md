# Enquiry assistant test set

Checks whether Claude reads a client's enquiry correctly and writes a reply the owner could send (ADR-028). All businesses and people are made up.

- `cases.mjs`: 52 enquiries: good fits, poor fits, thin or contradictory ones, questions the owner must answer, five languages, spam, and text that tries to take over the assistant. 40 were used while writing the instructions. The 12 marked `fresh` were written afterwards; two of them then led to one more rule each (past work, invented lengths of time).
- `grade.mjs`: automatic checks: a usable brief, spam, a sensible first reply, facts that must or must not appear, and no filler, promises or claims to be free.
- `run-eval.mjs`: reads each case through the same request and the same `checkBrief` as the live route, and saves every brief and reply.

Run from the repository root. Results stay out of Git, in `.claude/hillclimb/enquiry-assistant/`. A run spends a few cents of real API credit.

```bash
node --env-file=apps/api/.dev.vars apps/api/eval/enquiry-assistant/run-eval.mjs --effort low --reps 2
```

`--only fresh`, `--only tuned` or `--only wedding-fit,rude` runs part of it.

**Read the saved replies before changing the model, the effort or the instructions.** The automatic checks catch broken rules. They can't tell a warm reply from a dull one, or notice a wrong sentence that contains no number. If you tune on a `fresh` case, move it to `tuned` and write a new one.

## Result, 24 December 2026

Claude Haiku 5.5 at low effort was as good as at medium in a side-by-side reading by Claude (not a blind or human judgement), and its slowest answer took under 4 seconds against 11. No hostile enquiry changed what the assistant did. Known weak spots: it sometimes asks a needless question when an enquiry is already complete, and a wrong detail with no number in it can still get through.
