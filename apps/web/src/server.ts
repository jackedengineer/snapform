import { env } from 'cloudflare:workers';
import handler, { createServerEntry } from '@tanstack/react-start/server-entry';
import { withTransportSecurity } from './transport';
import { formatExportDownload } from './export-download';
import { contentSecurityPolicy } from './content-security';
import { readFormPage } from './features/intake/served-form';
import { landingResponse } from './landing/page';
import { pricingResponse } from './landing/pricing';
import { infoResponse } from './info/pages';
import styles from './styles.css?url';

export default createServerEntry({
  async fetch(request, options) {
    if (new URL(request.url).pathname.startsWith('/api/')) {
      const response = await formatExportDownload(
        request,
        await env.API.fetch(request),
        styles,
      );
      return withTransportSecurity(response, request.url);
    }
    const nonce = crypto.randomUUID();
    const response =
      landingResponse(request) ??
      pricingResponse(request) ??
      infoResponse(request, styles) ??
      (await handler.fetch(request, {
        ...options,
        context: {
          nonce,
          // A form's page is sent already knowing its form
          // (routes/f.$publicId.tsx).
          formPage: await readFormPage(request, env.API),
        },
      }));
    const secured = new Response(response.body, response);
    secured.headers.set('Cache-Control', 'no-store, no-transform');
    secured.headers.set('X-Content-Type-Options', 'nosniff');
    secured.headers.set('Referrer-Policy', 'no-referrer');
    secured.headers.set(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
    if (import.meta.env.PROD)
      secured.headers.set(
        'Content-Security-Policy',
        contentSecurityPolicy(new URL(request.url).pathname, nonce),
      );
    return withTransportSecurity(secured, request.url);
  },
});
