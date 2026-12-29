> **Historical implementation/QA snapshot — not current execution instructions.**
> Current hosting is Cloudflare Workers Static Assets from `main`; the hosting Worker name remains `mdeelicious-website-staging`. Locked Production resources `mdee-visits` and D1 `mdee-visits-production` have already been prepared separately from QA, with verified aggregate 0 and receipts 0. Both public and write gates remain false; the frontend draft remains disabled with an empty endpoint.
> Do not repeat resource creation, import/reset QA, rotate credentials, or follow the historical Vercel/OAuth blocker statements below as current instructions. Confirm live bindings and flags using the operator final-alignment evidence before any future action. No publication or activation is approved by this document. Manifest commit fields identify review/provenance bases, not a committed integrated draft.

# Visitor Counter v2 — QA handoff (not production activation)

Local production-preparation integration: branch `preparation/visitor-counter-v2-production`, base `4d07f47c911efc7e377325302c09333a495fafc9`. Feature source/tests below are transplanted from `589d63c3c39a1fca8ad4d36a049455154befd6ba`; its original worktree is untouched. Config remains disabled/empty. Existing backend Production preparation is a separate parent-owned evidence set; this draft neither provisions resources nor authorizes publication/activation. Re-run browser/Analytics acceptance before release; the local 43-test suite does not replace it.

Branch `visitor-counter-v2` is prepared from company `origin/main`, reusing the existing counter implementation and its pending activation fixes. The old worktree is untouched. Only bounded counter additions and bilingual counter privacy paragraphs are inserted into the nine current active HTML files; existing content, marketplace links, official Organization schema, Facebook links and Analytics are preserved.

## Configuration gate

`asset/mdee-visit-counter-config.js` remains disabled with an empty endpoint. Local tests override that file only in a loopback test HTTP handler, pointing to a fresh local workerd/D1 instance. No remote QA or Production totals are imported. Test numbers in screenshots are QA session counts, not business production visits.

## Acceptance commands

Run `npm ci --ignore-scripts --no-audit --no-fund` and `npm test` from `infra/visitor-counter`. From repository root run each browser runner with a new `--out` directory:

- `python tests/counter_activation_e2e.py --out <fresh-directory>`
- `python tests/counter_direct_e2e.py --out <fresh-directory>`
- `python tests/counter_response_loss_e2e.py --out <fresh-directory>`
- `python tests/analytics_smoke.py --out <fresh-directory>`

Browser tests require Python websockets, local Chrome/Edge and Node on PATH. npm dependencies are pinned; no Cloudflare credentials are needed for local runtime/D1 tests. Analytics collection is intercepted in its disposable browser and is not sent to the live GA property.

## Production approval still required

Before any public release, verify the intended Cloudflare account and bind a separately approved fresh Production D1 database with zero aggregate/receipts. Never reset QA or transfer QA numbers. Verify a separate Production secret, disabled write gate, allowed official origins, logging and current Free limits. Read-only readiness checks precede separately approved activation; do not POST to Production for tests. Push/Preview, merge/live publication and activation are separate owner decisions. No DNS changes or paid subscriptions are part of this QA work.

The existing remote QA endpoint can be read but currently has increments locked. Local real-runtime acceptance is not a new validation of remote write capability or of the account's current binding/secret inventory.

## Limits

A session is an estimate (30 minutes inactivity), not a unique individual. Forged origins and newly generated UUIDs can inflate totals: CORS, hashing and per-isolate rate limiting are basic controls, not comprehensive bot prevention or a global quota. Browser storage/Web Locks unavailable means display-only. Provider network metadata processing is disclosed in Privacy. The counter is independent from optional GA4 consent; rejecting Analytics does not enable Google collection, nor does it erase the independent accumulated counter.
