# ADR-031: The assistant is called Vicky

Accepted 25 December 2026 from the user's product decision. It changes the name people see in the features from [ADR-026](ADR-026-ai-form-building.md) and [ADR-028](ADR-028-enquiry-assistant.md), not how they work.

## Decision

**One name for everything the assistant does.** Building a form from a description, reading enquiries, suggesting the next step and preparing a reply are all Vicky's work. Pages say "Vicky", not "Claude" or "AI".

**The provider is still named where data is involved.** Wherever a page says what is sent and to whom, it names Anthropic: the form description box, Your business, the privacy page and the landing page's question about who sees the answers. A name of our own must never hide that a third party receives the data.

**Vicky is never presented as a person.** The first mention on a page says it is Snapform's AI assistant or AI chief of staff. Clients never meet Vicky: a reply is the owner's, in the owner's name.

**No pronoun.** Pages repeat the name or leave it out.

**Code, prompts, logs and earlier decisions keep "assistant" and "Claude".** They describe the model, and a prompt changes only with its evaluation run.
