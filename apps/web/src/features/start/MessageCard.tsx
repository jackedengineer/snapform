import { useEffect } from 'react';
import { useGrow } from '../forms/BlockInspector';

// The words around the questions, edited like a question: the intro clients
// open on and the thank-you they finish on.
export function MessageCard({
  id,
  name,
  note,
  title,
  titleLimit,
  description,
  onChange,
}: {
  id: string;
  name: string;
  note: string;
  title: string;
  titleLimit: number;
  description: string;
  onChange: (message: { title: string; description: string }) => void;
}) {
  const heading = useGrow(title);
  const text = useGrow(description);
  useEffect(() => heading.current?.focus(), [id, heading]);
  return (
    <section className="block-inspector" aria-labelledby="inspector-title">
      <div className="inspector-bar">
        <h2 id="inspector-title">{name}</h2>
      </div>
      <div className="question-card">
        <label className="visually-hidden" htmlFor="message-title">
          Title
        </label>
        <textarea
          ref={heading}
          id="message-title"
          className="card-label"
          rows={1}
          maxLength={titleLimit}
          placeholder="Add a title"
          value={title}
          onKeyDown={(event) => {
            // Enter leaves the heading for the next thing to write.
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            text.current?.focus();
          }}
          onChange={(event) =>
            onChange({ title: event.target.value, description })
          }
        />
        <label className="visually-hidden" htmlFor="message-text">
          Message
        </label>
        <textarea
          ref={text}
          id="message-text"
          className="card-description"
          rows={1}
          maxLength={2000}
          placeholder="Add a message (optional)"
          value={description}
          onChange={(event) =>
            onChange({ title, description: event.target.value })
          }
        />
      </div>
      <div className="inspector-foot">
        <p className="field-help">{note}</p>
      </div>
    </section>
  );
}
