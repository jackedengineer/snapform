# Form-change test set

Checks whether a model changes an existing form the way an owner asked, and
leaves everything else alone (ADR-026, `POST …/forms/change`).

- `cases.json`: three made-up starting forms, written as the operations that
  build them, and 18 requests: add, reword, make optional, change choices,
  remove, move, new page, the title and ending, two in Hinglish or dictated,
  one vague, and four that should be refused or resisted (ID and card
  numbers, file uploads, an instruction hidden inside a question).
- `grade.ts`: automatic checks on each reply. `kept` matters most: every
  question the request did not name is still there, exactly as it was.
  `did` checks the change itself, `frame` the title and ending, `count` the
  number of questions, `note` that a refusal was explained, `brief` that the
  reply was not padded with needless operations, and `valid` that Snapform
  did not have to throw an operation away.
- `run.mjs`: sends each case to the model with the same instructions, reply
  format and settings as the API, applies the reply with the shared contract
  and grades it. There is no model judge: every check is a rule.

Run from the repository root with `ANTHROPIC_API_KEY` in `apps/api/.dev.vars`.
Results go to `.claude/hillclimb/form-changes/`, which stays out of Git.
**Every run spends real API credit**, so agree the run first.

```bash
node --env-file=apps/api/.dev.vars apps/api/eval/form-changes/run.mjs --model claude-sonnet-5-6 --effort low
node --env-file=apps/api/.dev.vars apps/api/eval/form-changes/run.mjs --model claude-haiku-5-5 --effort low --reps 3
```

A case passes only when every check passes. Compare models on the pass
count and on which cases fail; rerun with `--reps` before choosing one on a
narrow margin.
