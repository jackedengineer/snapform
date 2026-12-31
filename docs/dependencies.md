# Dependency decisions

Only packages needed by an implemented slice are installed. Exact versions and transitive resolution are committed in pnpm-lock.yaml. This inventory was read from the installed package manifests on 28 October 2026; all runtime packages below are MIT licensed. Native HTML/CSS, fetch, URL, Intl, AbortSignal and Web Crypto cover controls, presentation, HTTP, dates, cancellation and request IDs.

## Installed runtime

| Package                | Exact version   | Purpose and native alternative                                                                                            |
| ---------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| React / react-dom      | 19.3.1 / 19.3.1 | Chosen UI renderer and hydration; handwritten DOM state would conflict with the selected frontend framework               |
| @tanstack/react-start  | 1.169.4         | Selected SSR/build framework on Workers; avoids owning SSR/hydration plumbing                                             |
| @tanstack/react-router | 1.170.46        | Typed routes and document/error boundaries; native navigation remains used for full reloads                               |
| @tanstack/react-query  | 5.105.0         | Remote mutation lifecycle, no retries on commands, no persisted mutation cache; native fetch performs transport           |
| express                | 5.3.0           | User-selected API middleware/router, only in the Worker bundle; not sent to browsers                                      |
| zod                    | 4.6.7           | One shared runtime boundary for browser/API inputs and explicit review output; avoids inconsistent handwritten validation |

Contracts import zod's functional `zod/mini` entry through `packages/contracts/src/zod.ts`, which installs the same English messages the method build loads. The method build attaches every schema method, JSON Schema output and cycle memoizer to each schema; the browser ships those even when unused. Same package and version, so no license or lockfile change. On the launch build it cut the shared contract chunk from 34.72 to 20.44 KiB gzip, all emitted JS from 238.78 to 224.58 KiB, and the editor route from 192.41 to 178.12 KiB.

No database/auth/payment/AI/storage SDK, CSS framework, component kit, animation, date, utility, HTTP-client or global-store package is installed in anticipation of future work. Better Auth, Drizzle and provider integrations are selected in the full specification and will be reviewed when their slice is built.

## Measured cost and budgets

The first production build emitted about **153.2 KiB total client JS gzip**, **2.7 KiB CSS gzip**, and a **36.1 KiB Latin variable font**. The notification release measures 199.96 KiB JS, 7.85 KiB CSS and 36.07 KiB primary font. The separately loaded Latin Extended font is about 17.8 KiB. These are emitted sizes, not isolated per-library attribution or actual network transfer on every visit. The user-approved [ADR-022](decisions/ADR-022-route-performance-budgets.md) establishes per-route JS limits and a 230 KiB aggregate ceiling; CSS remains 20 KiB and primary font 40 KiB. `pnpm check:bundle` gates all of them. The graph checker reuses the existing development-only TypeScript compiler rather than adding a parser dependency; no browser/Worker runtime bytes are added.

The web auxiliary Express Worker bundle is about 313.7 KiB gzip; the standalone Wrangler API dry-run is about 419.6 KiB gzip because its bundler differs. Neither contributes to browser JS. No database/model/network latency or hosted CPU budget is established by those sizes. Inspect the artifact and measure runtime before changing libraries.

## Development-only tools

Cloudflare Vite plugin 1.66.0, Cloudflare Vitest plugin 1.4.9, Vite 8.3.7, React Vite plugin 6.1.2, Wrangler 4.154.0, Vitest/coverage-v8 5.0.5, ESLint 10.13.0, @eslint/js 10.0.1, typescript-eslint 8.72.1, globals 17.4.0 Prettier 3.9.10 and the pinned @types packages are tooling. Prettier provides consistent reviewable formatting and a CI check; it adds no application runtime code. Their package licenses are MIT, except Wrangler (MIT OR Apache-2.0). TypeScript 6.0.3 is Apache-2.0. TypeScript 7 was rejected because the lint parser does not support it; no peer override was used.

The official test plugin requires Vitest 4.1+ or 5; 5.0.5 is pinned. Local Workers compatibility date is 2026-10-23, supported by both pinned runtime toolchains. Generated runtime declarations are reproducible and ignored; generated route types are committed. `pnpm audit --prod --audit-level high` is a blocking CI check; an audit is time-specific evidence, not a permanent assurance. Transitive notices remain in package distributions/lockfile; review them before distributing a release.

## Database/auth foundation additions

Neon serverless driver 1.2.0 and Drizzle ORM 0.45.4 supply request-scoped interactive Postgres transactions. Better Auth and its official Drizzle adapter 1.7.14 supply established credential/session policy. Drizzle Kit 0.31.11 is development-only schema generation. These packages are MIT licensed. Node 24 and Workers already provide WebSocket and native crypto; no `ws`, hashing wrapper, connection proxy or new browser dependency was added. The auth factory is not yet exposed as a completed user interface.

The audit found GHSA-67mh-4wv8-2f99 in Drizzle Kit's legacy esbuild transform helper (0.18.20). A scoped pnpm override selects already-used esbuild 0.25.12 for that helper. CLI generation and the checks validate the change rather than applying a forced blanket upgrade. The two deprecated esbuild-kit helper packages remain tooling dependencies; no esbuild development server is started by the application. [Primary advisory](https://github.com/evanw/esbuild/security/advisories/GHSA-67mh-4wv8-2f99).

The audit found GHSA-2xrw-5p2q-h55j in js-yaml 4.3.2, which reaches the web app only through xmlbuilder2 under TanStack Start's build plugin. A scoped pnpm override selects the patched 4.3.3 (MIT) for that path; nothing else changes version. [Primary advisory](https://github.com/advisories/GHSA-2xrw-5p2q-h55j).

Better Auth uses its officially documented `better-auth/minimal` initializer with the Drizzle adapter. Standalone API upload fell from 808.68 to 704.61 KiB gzip (104.07 KiB removed); no auth code is added to the browser bundle by the server integration. Native fetch handles Resend; no additional email SDK is installed.

## Response job Worker

`apps/jobs` reuses the existing contracts, Drizzle and Neon driver. Native
Cloudflare Cron/Queues and structured JSON logs add no external SDK or browser
runtime. The standalone job artifact is 216.26 KiB gzip (deployment startup
24 ms); client assets are unchanged by this workspace. No license or transitive
package graph changed; the lockfile adds workspace links only.

## Operator recovery tooling

Archive/transfer scripts use native Node streams, filesystem operations and AES-256-GCM;
no S3 SDK or application runtime dependency is added. The absent
system `pg_dump` is supplied by the already installed local Docker engine and
its existing official PostgreSQL 18.6 Alpine image, pinned to digest
`sha256:77f585114c32fbca283dc835b0596f4e52b51b4c6662d7810b2f4084f60a1873`.
The PostgreSQL clients use the PostgreSQL License. Exporting runs only client
commands and creates no database. A separately approved local restore drill used
a disposable server with network mode none and no ports, then removed it. Docker must target a local Unix
socket; database secrets reach the client through environment, never arguments.
Native installed PostgreSQL clients are the alternative. This tooling adds
zero browser/API/Jobs bundle bytes. The first encrypted operator export measured
190,162 bytes for 22 table-data entries; that is export integrity evidence,
not restore or automated backup completion.

Backup transfers invoke the existing system curl (local 8.6.0), using its
maintained TLS and SigV4 implementation through private stdin configuration.
The alternative is maintaining request-signing code or adding an SDK. No package
is installed and application bundle cost is zero. curl uses the permissive
[curl license](https://curl.se/docs/copyright.html); CLI behavior follows its
[official manual](https://curl.se/docs/manpage.html). GitHub runners provide the
same command; a live scoped-key roundtrip remains required before automation.

The R2 deletion-ledger reader uses `@rgrove/parse-xml` **5.0.0**, pinned as a
development-only recovery-tool dependency. Its implemented purpose is parsing
bounded S3 ListObjectsV2 XML, including opaque pagination tokens. Node 24.14 has
no native `DOMParser`; a custom XML parser would require maintaining XML syntax,
entity and malformed-document handling. The package has zero dependencies and
uses the [ISC license](https://github.com/rgrove/parse-xml/blob/main/LICENSE).
The selected Node distribution measures 47,174 bytes of JS (9,883 gzip across 15
modules); installed package size including sources is 211,924 bytes. On this Mac,
a fresh Node process imported it in 8.01 ms; parsing 1,000 listing entries took
1.22 ms median across 25 samples. It is imported only by recovery scripts.
Browser/API/Jobs bundle cost remains zero and is checked by the application build.
Its [documented parser](https://github.com/rgrove/parse-xml) does not resolve external
DTDs/entities; the reader also rejects DOCTYPE before parsing and bounds body size.

## AI form building (ADR-026)

`@anthropic-ai/sdk` 1.25.0 (Apache-2.0) is the official client for the Claude API, the only AI provider (ADR-026). It is an API Worker dependency and never reaches a browser. It supplies typed request and response shapes, streaming with structured outputs, retries with backoff and typed errors; a hand-written `fetch` client would have to re-implement and keep up with all of those as the API changes. Its three transitive dependencies are `standardwebhooks`, `json-schema-to-ts` and `@opentelemetry/api`. The first slice imports only its types, so it adds nothing to the Worker bundle yet; the bundle size is measured and recorded here when the first call lands.

`@opentelemetry/api` 1.10.0 (Apache-2.0) is a root development dependency for one reason: the SDK depends on it, and it is also an optional peer of Drizzle and Better Auth. Without it at the workspace root, pnpm installs two copies of Drizzle (one per peer set) and their types no longer match. Declaring it once keeps a single copy. Snapform's code does not import it.
