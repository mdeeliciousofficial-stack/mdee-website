# Visitor counter backend — preparation only

No deployment, account creation, authentication, remote D1, DNS, Vercel, or GA4 changes are part of this artifact. The example config is deliberately local-only: its all-zero database UUID must never be mistaken for a production database. Miniflare tests require no account and exercise actual workerd + local D1 SQLite, not a SQL mock. No paid services are needed for these tests. Future deployment needs separate approval and review of then-current Free plan limits.

## Local verification

From this directory, with Node >=22.19 on PATH:

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Miniflare 5.20261208.1 is pinned with a lockfile (npm registry latest checked during preparation). Its exported `convertV4MiniflareOptions` adapter accepts the older ergonomic worker/binding options; runtime is still Miniflare 5/workerd. For restart persistence tests use the native V5 `resourcePersistencePath` option after conversion; the legacy `d1Persist` field is ignored by this adapter. Tests create isolated local D1 databases and dispose them afterward; production data is never queried.

## Private server-to-server contract

- Module default export `fetch(request, env)`, D1 binding `DB`, server-only secret `COUNTER_TOKEN`.
- `GET /total`, `POST /visit`; both require exact `Authorization: Bearer <secret>`. Missing/blank secret or DB fails closed with 503. Fixed-length SHA-256 authentication buffers are compared with workerd `crypto.subtle.timingSafeEqual`.
- POST requires application/json, <=1024 UTF-8 bytes (stream is bounded even without Content-Length), exactly one parsed property `visit`, UUID-v4 value. UUID text is lowercased before hashing.
- Success is only `{ "value": <nonnegative safe integer> }`. Failures have empty bodies: 400 invalid input/query, 401 authentication, 403 browser-origin/fetch metadata, 404 unknown path, 405 wrong method, 413 oversized body, 415 wrong media type, 503 unavailable/DB failure/ceiling.
- All responses are private/no-store. Private routes have no browser CORS. There are no reset/delete/admin routes, outbound requests or application logs. Never expose the bearer secret to browser code. The old Vercel proxy is archived only as a test fixture, outside the deployable api directory.

## Direct browser contract

### Activation / read-only control

`COUNTER_WRITES_ENABLED` must be the exact string `true` to accept increments. Missing, false or malformed values are fail-closed read-only. Valid increment POSTs on both public and private routes return **423 with an empty body before D1 operations** when locked; authentication/origin/method gates still apply. GET and valid OPTIONS remain available. Success JSON remains exactly `{ "value": integer }`.

The `X-MDEE-Counter-Active` response header reports `true`/`false` and is exposed through public CORS. The browser checks readiness before a new claim, distinguishes unconfirmed attempts from confirmed sessions, and confirms only a valid successful POST. A definitive inactive rejection must not consume a session; ambiguous responses must preserve the UUID without blind retry. Legacy storage is not proof of acknowledgement. Test all of this in QA before using the switch on Production.

See `docs/visitor-counter-rollback.md` at repository root for approval-gated activation, pause, backup and recovery. A rollback to old Worker code that ignores the new write flag is not a safe way to pause counting; close public access before any such separately approved rollback. Never reset aggregate or swap the database.

- Public GET `/public/total`, POST `/public/visit`, and narrow OPTIONS preflight use the same persistent D1 aggregate and hashed receipts as private routes; the browser sends no Authorization. Body validation and error payloads remain strict. No Vercel Function is required.
- Public access is disabled unless `COUNTER_PUBLIC_ENABLED=true`, `COUNTER_ENVIRONMENT=qa|production`, and `COUNTER_ALLOWED_ORIGINS` is a JSON array of exact origins. QA allows loopback origins with explicit ports only; Production allows only the two official HTTPS domains. No wildcard or arbitrary Preview origin is accepted. Public Authorization headers are rejected.
- `COUNTER_PUBLIC_REQUESTS_PER_MINUTE` controls a constant-memory, best-effort per-isolate throttle (default 120; 1..1000), including preflight requests. It can reset at runtime restart and is neither a global cap nor anti-bot protection. CORS is not authentication: non-browser callers can forge Origin and create new UUIDs; quotas and totals remain susceptible to abuse.
- Browser config in `asset/mdee-visit-counter-config.js` is tracked disabled with an empty endpoint. Enable only for an approved, separate environment. Browser QA must not use Production; Production must never use `mdee-visits-qa`.
- A direct network connection exposes browser/network metadata to Cloudflare as hosting provider. The application stores no such metadata in D1; request credentials are omitted and referrer policy is no-referrer. See the bilingual Privacy Notice and `docs/visitor-counter-setup.md` for limits and release gates.

## Storage and concurrency

`migrations/0001_counter.sql` is additive and rerunnable: CREATE IF NOT EXISTS and INSERT OR IGNORE initialize without resetting an existing count. `counter` stores the aggregate separately from `receipts`. A SQLite AFTER INSERT trigger increments atomically only when a new digest receipt is inserted. D1 batch transactions include pruning, receipt insertion and total read. The receipt insert uses ON CONFLICT(digest) DO NOTHING (not INSERT OR IGNORE, which could suppress trigger constraint failures). Exceeding Number.MAX_SAFE_INTEGER rolls the transaction back.

Receipt SHA-256 digests expire logically after 48 hours from first acceptance, not refreshed by retries. GET `/total` and `/public/total` execute only the aggregate SELECT; they never prepare cleanup or other write queries, even while increments are enabled. Only an accepted valid increment POST with writes enabled prunes at most 100 expired receipts through the expiry index; it may additionally remove its own one expired digest so a backlog cannot block reuse. Locked POSTs perform no D1 operations. No aggregate is deleted or reset. With no accepted increment POSTs, while writes are locked, or during a backlog, physical expired rows can remain longer than 48 hours until subsequent accepted increment POSTs; 48 hours is the deduplication window, **not a guaranteed physical deletion deadline**. No scheduled cleanup has been provisioned.

A digest is a short-lived **pseudonymous technical identifier**, not a promise that no personal-data processing occurs. The application persists no raw visit UUID, IP, headers, URLs, names or customer fields. Infrastructure providers may still process request metadata under their own settings/terms; deployment privacy and retention configuration require separate review. Configure platform logging accordingly (example observability is disabled).

This counts accepted visit tokens, not verified people. A legitimate caller can create new tokens; this is not an anti-fraud or bot-protection system. Free-tier capacity and storage depend on real traffic, retries, retention cleanup and provider limits.
