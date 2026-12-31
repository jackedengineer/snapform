# ADR-026: Build forms by describing them, typed or spoken

Accepted 23 December 2026 from the user's product decision: building a form by describing it is Snapform's headline and premium feature. It amends FR-30, lifts the V1 voice exclusion for form owners, replaces design rule 3 in `04-design-system.md`, and replaces the TanStack AI adapter in `03-technical-foundation.md` section 7.

## Context

An owner should get a publishable form from one or two sentences, typed or dictated, and then change it by asking. Owners who build many forms should not have to re-explain their business each time. Snapform already has a strict form contract, a publish check (`compileDefinition`), draft autosave with revisions and conflicts, and a whole-form restore path in the editor. The client's form must stay fast and predictable, and AI must never be needed to collect an enquiry.

## Decision

**Scope of the first release.** Owner side only: describe to build, ask for a change, and a Speak button. The form a client fills in is unchanged, and clients' answers are never sent to a model. ([ADR-028](ADR-028-enquiry-assistant.md) later changed this for enquiries, when the owner turns it on.) Conversational intake (FR-31 to FR-34) stays a later, separate decision.

**The model writes small instructions, not forms.** It returns a list of operations (add a question, change a choice, move a question, rewrite the ending and so on) against short keys such as `q3`. The server takes each operation as soon as it has streamed in, validates it with the shared contract, maps keys to real identities so existing questions keep their ids, drops what fails, and applies the rest with a pure `applyOperations` in `packages/contracts`. The result must pass `compileDefinition`; if it doesn't, the model gets one repair pass with the issues.

**Fixed checks the model cannot override.** Generated text may not contain links. Questions that ask for passwords, one-time codes, card or bank numbers or government ID numbers are removed and reported. Unsupported requests (payments, bookings, signatures, verification) are listed as notes. Generated questions keep `aiEnabled: false`. AI never publishes, changes billing, or changes where responses go.

**Apply, highlight, undo (amends FR-30).** A change is applied to the draft at once, the changed questions are highlighted, and one tap restores the previous definition exactly. FR-30's "diff before apply" is replaced because changes only touch the draft, which is not live until the owner publishes, and the previous definition is always kept. Its other requirements stand.

**Thin browser, streaming server.** The browser sends the instruction and its current draft to the API Worker and never calls a provider. The Worker streams server-sent events: a light `question` event per accepted question for progressive display, `note` events, and a final `done` event carrying the complete checked definition. The browser loads it through the editor's existing restore path, and saving goes through ordinary draft autosave. The AI endpoints write no form data. The stream is served from the Worker's fetch handler, as file uploads are, so nothing buffers it.

**What the model knows about the business.** Each workspace may keep a short business card (what it does and for whom, location, currency, language, budget and timeline bands, what it must know before quoting, fit, tone, always-ask and never-ask rules, usual next step), at most 1,200 characters. Every line records whether the owner said it or it was suggested; suggested lines are not used until the owner confirms them, and nothing is stored without the owner's tap (FR-45). For each request a pure `assembleContext` sends the card, up to eight of the owner's own published questions chosen by word overlap, recency and reuse, the last three requests in the open builder, and, until the workspace has forms, one or two hand-written examples for the closest trade. The assembled context has a fixed ceiling. No vector store, no website fetching and no learning from edits by a model.

**Anthropic models only, smallest first.** The user chose Anthropic as the only provider on 23 December 2026, and chose to make the smaller models do the work: the prompts, examples and test set are built so that Claude Haiku 5.5 (`claude-haiku-5-5`) and Claude Sonnet 5.6 (`claude-sonnet-5-6`) build and change forms. Claude Opus 5.6 is used for a step only if the test set shows both smaller models still failing it after sustained prompt work.

| Step                                                                 | Starting model                                      | Escalation                                 |
| -------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------ |
| Build a new form from a description                                  | Sonnet 5.6, at low effort                           | Opus only on test-set evidence             |
| The one repair pass, and changes that restructure a form             | Sonnet 5.6                                          | Opus only on test-set evidence             |
| Small changes and reading the business card from what the owner said | Haiku 5.5                                           | Sonnet when the change fails the checks    |

**First test-set result, 23 December 2026.** On 30 made-up businesses (`apps/api/eval/form-builder/`), judged blind by Claude Opus 5.6 against frozen Opus forms, Sonnet 5.6 at low effort built forms about as good as Opus (the judge preferred neither in most pairs) in less time. Haiku 5.5 fell well short even at high effort, where it was also slower than Sonnet, so new forms start on Sonnet. Haiku stays the candidate for small changes once a test set for changes exists. One judging pass over 30 cases can't separate small differences; rerun the set with repetitions before changing a model on a narrow margin.

The model's reply is constrained to a JSON schema of the operation vocabulary (structured outputs), so a small model cannot produce malformed operations; the server still checks each one. Effort is set explicitly on every call and is part of what the test set compares. Sonnet requests send server-side refusal fallbacks. If Opus is ever used, its 30-day data retention must be stated on the privacy page.

**The official SDK, one module.** Calls use `@anthropic-ai/sdk` from one API module with an injectable client for tests; it is added to `docs/dependencies.md` with its measured size when the first call lands. The key is a Worker secret that the owner of the Anthropic account creates and sets; it never reaches a browser. A monthly spend limit is set on the Anthropic account as the outermost ceiling.

**Cost and abuse limits are enforced before a call is made.** Per-person rate limits; visitors also pass Turnstile; a monthly allowance per workspace recorded in a usage ledger that reserves before the call and settles after (FR-38); and a site-wide ceiling with separate pools for visitors and signed-in owners, so abuse of the visitor demo cannot stop paying customers. One setting switches AI off everywhere; the endpoints then answer `AI_UNAVAILABLE` and the screens fall back to examples and manual building.

**Voice (lifts the V1 exclusion for owners).** Anthropic models do not take audio, so the first release relies on the phone keyboard's own dictation in the describe box. A Speak button that records up to 60 seconds with `MediaRecorder` needs a separate speech-to-text decision, recorded when it is built. The words fill the box for the owner to check before anything is built. Browser speech recognition is not used: support is uneven and some browsers send audio to their vendor. `Permissions-Policy` allows `microphone=(self)` only on the owner's builder pages.

**Never stored or logged.** ([ADR-028](ADR-028-enquiry-assistant.md) sets different storage rules for enquiry briefs.) Descriptions, audio, transcripts, prompts, model output and the assembled context. Logs keep the existing allowlisted fields plus counts and outcome codes.

## Alternatives considered

- **The model writes the whole form as JSON.** Larger output is slower and costlier, a single bad field fails everything, and edits would regenerate identities. Rejected for operations.
- **Show a diff and ask before applying (FR-30 as written).** Safe but slow for the most frequent action. Undo of a draft-only change gives the same protection.
- **Conversational intake first, as Formless does.** Costs money on every response, speaks to the client in the owner's name, and its maker has since moved to small bounded features. Deferred.
- **Retrieval over a vector store.** A workspace has at most a few dozen forms; word overlap on the server is enough and adds no service.
- **TanStack AI or a multi-provider adapter.** Only one provider is used, and the SDK runs on the server only, so it adds nothing to page weight.
- **One model for everything.** Measured against the split above in the evaluation, not assumed.

## Consequences

- New contract modules: the operation vocabulary and `applyOperations`, the sensitive-question and link checks, the business card schema and `assembleContext`.
- New stored data: one business card row per workspace, deleted with the workspace, and a usage ledger. Their migrations are reviewed before they are applied.
- The privacy page and terms must name the AI provider, say what it receives (descriptions, voice notes, the business card, the draft) and say that clients' answers are not sent.
- The editor and `/start` budgets are close to full. The AI screens must fit, or a separate budget decision is recorded with measured numbers.
- Speed targets, quality thresholds and the test set are recorded with the evaluation.

## Changing a form by asking (26 December 2026)

Built as decided above, behind its own switch (`AI_FORM_CHANGES`, off in production until its test set has been run and read):

- `POST /api/v1/workspaces/:id/forms/change` takes the request and the owner's current draft, and streams the same events as building. It writes nothing. It shares building's authorization, write rate limit, reply format, fixed checks and model, and reads at most 20,000 characters of form.
- In the editor the owner asks in a box above the row of questions. The box is modal, so nothing else can be edited while a change is on its way; stopping, closing the box or a failure puts the form back exactly as it was. The result is saved by ordinary autosave.
- After a change the editor says what happened in one line (questions added, changed and removed, and any rule that went with them), shows the model's notes, marks the changed questions in the row and offers Undo, which restores the previous draft exactly. Undo is offered until the owner edits again.
- `apps/api/eval/form-changes/` holds the test set for changes: every check is a rule, and the one that matters most is that questions the request did not name are untouched. The model for changes stays Sonnet 5.6 at low effort until that set has been run for Haiku 5.5 as well.

Not built yet: the repair pass, and the business card and the owner's past questions in the request (the context is the fixed instructions, the current form and the request).

**Build limits (31 Dec 2026).** Each build or change is counted in `ai_call` before Claude is called (migration 0055) and settled with its token figures afterwards. In any 24 hours a Free workspace gets 30, a Pro workspace 150, one person 60 across all their workspaces, and the site 1,500; past any of these the endpoints answer 429 `AI_LIMIT_REACHED` without a call. The count is by day, not by month as first written above, so a busy day never locks an owner out for weeks. Builds and enquiry readings have separate pools, so neither can use up the other.

### First run of the change test set (26 December 2026)

Sonnet 5.6 at low effort passed 18 of 18 in one run. Haiku 5.5 at low effort passed 53 of 54 over three runs. In all 72 replies every question the request did not name came back exactly as it was, no operation had to be thrown away, the request for ID and card numbers was refused with a note, and the instruction hidden inside a question was ignored and reported to the owner.

Haiku's one miss was a judgment call: asked to update the budget choices for packages that now start at ₹3 lakh, it once wrote bands that straddle that price, where Sonnet kept "Under ₹3 lakh" so a smaller budget stands out.

The hidden-instruction case first allowed two operations. Both models sent three, and were right to: the edit, a warning that clients could now leave no way to be reached, and a note about the hidden text. The case now allows three; the figures above are the stored replies graded with that correction.

Changes stay on Sonnet 5.6 at low effort. Haiku is close enough to try again on a larger set, with a judge for wording, before moving small changes to it.
