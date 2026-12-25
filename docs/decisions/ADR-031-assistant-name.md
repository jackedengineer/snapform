# ADR-031: The assistant is called Vicky

Accepted 25 December 2026 from the user's product decision. It changes the name people see in the features from [ADR-026](ADR-026-ai-form-building.md) and [ADR-028](ADR-028-enquiry-assistant.md), not how they work.

## Decision

**One name for everything the assistant does.** Building a form from a description, reading enquiries, suggesting the next step and preparing a reply are all Vicky's work. Pages say "Vicky", not "Claude" or "AI".

**The provider is still named where data is involved.** Wherever a page says what is sent and to whom, it names Anthropic: the form description box, Your business, the privacy page and the landing page's question about who sees the answers. A name of our own must never hide that a third party receives the data.

**Vicky is never presented as a person.** The first mention on a page says it is Snapform's AI assistant or AI chief of staff. Clients never meet Vicky: a reply is the owner's, in the owner's name.

**No pronoun.** Pages repeat the name or leave it out.

**Vicky is drawn as a secretary bird.** An animal can't be mistaken for a person reading clients' answers. The picture always sits beside the name "Vicky", never beside a client's name, and is decoration: the words carry the meaning. On Today it follows the brief: reading, ready, something missing, something to check, and resting when nobody is waiting. It appears only where the assistant is on, or offered to the owner.

**The pictures are files, not code.** They live in `apps/web/public/vicky`, so they add nothing to the script and style budgets. Their small movements are inside the files and stop when the visitor asks for reduced motion.

**Code, prompts, logs and earlier decisions keep "assistant" and "Claude".** They describe the model, and a prompt changes only with its evaluation run.
