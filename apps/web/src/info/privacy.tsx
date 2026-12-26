import { PublicInfo } from './PublicInfo';
export function Privacy() {
  return (
    <PublicInfo
      title="Your information, explained."
      intro="How Snapform handles information. Updated 26 December 2026."
    >
      <section>
        <h2>Who manages your information</h2>
        <p>
          Snapform provides the form service. The business sharing a form
          decides what to ask and how to use the responses. Contact that
          business about its use of your submission, and contact Snapform about
          your account or the service itself.
        </p>
      </section>
      <section>
        <h2>What the service stores</h2>
        <p>
          Account information includes your name, email, password hash and
          session information. Workspaces store form drafts, published versions
          and responses. Technical records help us diagnose requests and
          delivery failures. Operational logs are designed to exclude passwords,
          session credentials and raw answers.
        </p>
      </section>
      <section>
        <h2>Progress in your browser</h2>
        <p>
          A form saves progress before final submission. Browser recovery is
          available for up to seven days. Expired recovery data is cleaned when
          collection is next opened; browser site-data controls can also remove
          it. “Clear saved answers” removes that local recovery copy; it does
          not delete an already saved server response. Editors may also keep
          local draft recovery copies, which they can remove in the editor.
        </p>
      </section>
      <section>
        <h2>Infrastructure and delivery</h2>
        <p>
          Cloudflare hosts the application, protects public collection with
          Turnstile and stores encrypted backups in private R2 storage. Neon
          stores the PostgreSQL database. Resend sends account emails and, when
          a business has email notifications on, an email to that business with
          the answers in each new response. Uploaded files are not attached. An
          enabled business webhook sends response data to the destination
          configured by that business.
        </p>
        <p>
          Snapform’s AI assistant is called Vicky. Vicky runs on Claude, an AI
          model from Anthropic, our only AI provider. When a business asks
          Snapform to build a form from a description, that description is sent
          to Anthropic and Snapform doesn’t store it. When a business asks for a
          change to a form, the request and that form’s questions are sent the
          same way. When a business owner turns on prepared replies, the answers
          in its enquiries, and what the business wrote about itself, are sent
          to Anthropic to write a summary and a suggested reply for that
          business. Uploaded files and answers to email questions are not sent.
          The summary and suggested reply are stored with the response and
          deleted with it. A person at the business decides whether to send
          anything. Anthropic’s commercial terms don’t allow training models on
          this data, and it normally deletes it within 30 days, or keeps it
          longer when the law or a safety review requires it.
        </p>
      </section>
      <section>
        <h2>Calls you book</h2>
        <p>
          A business can send you a private link to pick a time for a call.
          Snapform stores the time you choose, the time zone you chose it in and
          where the call happens, and emails the details to you and to the
          business. Anyone with the link can see, move or cancel the call, so
          keep it to yourself. The call is deleted with your response. The
          business’s own hours and time zone are stored until it changes them or
          deletes its workspace.
        </p>
      </section>
      <section>
        <h2>Retention and deletion</h2>
        <p>
          Workspace owners choose how long responses are kept and can delete a
          response or a whole workspace. A deletion can be cancelled for 24
          hours; after that it is queued for permanent removal, which runs in
          scheduled batches rather than instantly. R2 backup objects are
          configured to expire after 30 days, and recovery tooling rejects older
          signed copies. Private operator copies require controlled cleanup. A
          deletion request must also be applied before recovered data is made
          accessible. Deleting a response does not remove emails already sent: a
          copy stays in the business’s inbox and with Resend for as long as each
          keeps it.
        </p>
      </section>
      <section>
        <h2>Access and requests</h2>
        <p>
          Workspace roles restrict access to forms and responses. You can ask
          about account information, corrections or deletion using the contact
          below. We verify authorization before disclosing or changing private
          information. We do not sell form answers or use them for advertising.
        </p>
      </section>
    </PublicInfo>
  );
}
