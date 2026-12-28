import { PublicInfo } from './PublicInfo';
export function Support() {
  return (
    <PublicInfo
      title="Get help"
      intro="Email us what happened and we’ll help. We read every message, though not around the clock."
      talk="first"
    >
      <section>
        <h2>Filling in someone’s form?</h2>
        <p>
          The business that sent it holds your answers, so ask them first to
          change or remove one. If the form itself is broken, email us.
        </p>
      </section>
      <section>
        <h2>Something failed in your workspace?</h2>
        <p>
          Tell us what you pressed and when. A form link or a response reference
          helps us find it.
        </p>
      </section>
      <section>
        <h2>Want your data removed?</h2>
        <p>
          Owners can delete responses and workspaces themselves. For anything
          else, email us from the account’s own address, so we know it’s you.
        </p>
      </section>
    </PublicInfo>
  );
}
