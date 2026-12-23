# Form-building test set

Checks whether a model builds a form an owner would publish from a short description (ADR-026). The aim is for Claude Haiku 5.5 and Sonnet 5.6 to do this well; Claude Opus 5.6 is the reference they are compared with.

- `cases.json`: 30 made-up businesses and requests, short, typical, dictated, Hinglish, Hindi, with a business card, and adversarial. Each lists what a good form must cover and must never ask.
- `grade.ts`: automatic checks (valid, finished, length, coverage, clean, contact, currency, note, script).
- `run-eval.mjs`: builds each form with the model under test, then a blind Claude Opus 5.6 judge decides whether the owner would publish it with at most one small edit and, against the Opus reference, which form is better. Adapted from Anthropic's eval runner: resumable, one row per finished case, failures recorded separately.

Run from the repository root with `ANTHROPIC_API_KEY` in `apps/api/.dev.vars`. Results go to `.claude/hillclimb/form-builder/`, which stays out of Git. Every run spends real API credit.

```bash
# Opus reference first (its forms are frozen for the comparisons)
EVAL_EFFORT=low node --env-file=apps/api/.dev.vars apps/api/eval/form-builder/run-eval.mjs \
  --flow .claude/hillclimb/form-builder --variant baseline --model claude-opus-5-6
# Then each smaller model as v1, v2, ...
EVAL_EFFORT=low node --env-file=apps/api/.dev.vars apps/api/eval/form-builder/run-eval.mjs \
  --flow .claude/hillclimb/form-builder --variant v1 --model claude-haiku-5-5
```

The first run stops until the harness is approved with `--approve-harness`, so a changed grader or test set never runs unreviewed.
