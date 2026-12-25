function acceptsGzip(request: Request) {
  // Cloudflare rewrites Accept-Encoding and keeps the visitor's own here.
  const accepted =
    request.cf?.clientAcceptEncoding ?? request.headers.get('Accept-Encoding');
  return /\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/.test(String(accepted ?? ''));
}

/** Finished HTML, sent without loading the app. */
export function staticPage(request: Request, html: string): Response {
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    Vary: 'Accept-Encoding',
  });
  // The Workers runtime compresses the body to match this header.
  if (acceptsGzip(request)) headers.set('Content-Encoding', 'gzip');
  return new Response(request.method === 'HEAD' ? null : html, { headers });
}
