import type { RazorpayEnvironment } from '@snapform/contracts/razorpay';
// Razorpay names (mode, keys, per-mode plans) are in RazorpayEnvironment; see docs/runbooks/billing.md.
export interface AuthEnvironment extends RazorpayEnvironment {
  DATABASE_URL: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  WEBHOOK_ENCRYPTION_KEY?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  AUTH_ALLOWED_RECIPIENT?: string;
  // AI form building (ADR-026): off unless AI_FORM_BUILDING is "on".
  ANTHROPIC_API_KEY?: string;
  AI_FORM_BUILDING?: string;
  // Changing a form by asking, in the editor: off unless this is "on".
  AI_FORM_CHANGES?: string;
  // Briefs and prepared replies (ADR-028): off unless this is "on".
  AI_ENQUIRY_ASSISTANT?: string;
  // Clients pick a call time (ADR-030): off unless this is "on".
  CALL_TIMES?: string;
  AUTH_RATE_LIMIT: RateLimit;
  WRITE_RATE_LIMIT: RateLimit;
  PRIVATE_IP_RATE_LIMIT: RateLimit;
}
