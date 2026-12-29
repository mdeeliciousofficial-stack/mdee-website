> **Historical implementation/QA snapshot — not current execution instructions.**
> Current hosting is Cloudflare Workers Static Assets from `main`; the hosting Worker name remains `mdeelicious-website-staging`. Locked Production resources `mdee-visits` and D1 `mdee-visits-production` have already been prepared separately from QA, with verified aggregate 0 and receipts 0. Both public and write gates remain false; the frontend draft remains disabled with an empty endpoint.
> Do not repeat resource creation, import/reset QA, rotate credentials, or follow the historical Vercel/OAuth blocker statements below as current instructions. Confirm live bindings and flags using the operator final-alignment evidence before any future action. No publication or activation is approved by this document. Manifest commit fields identify review/provenance bases, not a committed integrated draft.

# Production Preparation — status / gates

## Verified local implementation

GET `/total` and `/public/total` are strictly read-only: only SELECT is prepared and executed. Expired receipts are removed separately in the accepted increment POST transaction, after write authorization and validation. Locked POSTs touch no D1 data. No scheduler, extra endpoint, service or paid dependency is added.

New tests prove no write statement is prepared by public/private GET, active/locked, expired receipts survive GET, and valid duplicate POST cleanup does not reset or inflate the aggregate. The suite now has 43 passing tests. Real local Chrome/workerd/D1 activation, cross-page session deduplication, restart persistence, response-loss safety and GA4 regression were rerun after this change and passed. Runtime test data remains local QA only.

Basic input limits, UUID validation, exact-origin CORS, idempotency receipts and per-isolate throttle are retained. These are best-effort protections, not proof of a human visitor or a global abuse cap. No unnecessary anti-bot service or new subscription is introduced.

## Remote Cloudflare gate — NOT complete

The prior connector has baseline account access but insufficient Workers/D1 scopes. Workers inventory returned scoped HTTP 403; D1 returned authentication error. A new OAuth approval was opened, but had not completed at the last status check. The requested restricted scopes are Workers Scripts Read/Write and D1 Read/Write plus baseline account/user read, not DNS/Full/Admin/Billing Write.

Until the authorized account inventory and plan can be read back, do not create duplicate resources or claim that creating Production will incur no added subscription. Intended Production names remain `mdee-visits` Worker and `mdee-visits-production` D1, separate from QA. They are plans, not verified resources. When access is restored, inspect inventory before creation; require zero aggregate/receipts, independent secret and `COUNTER_WRITES_ENABLED=false`. Never test increments against Production or copy QA data into it.

The tracked frontend remains disabled with empty endpoint. A local commit does not mean a Production endpoint is configured, the website is deployed, or counting is active.

## Hosting gate — Vercel commercial suitability

Read-only review of the existing signed-in Vercel project page showed team `mdeeliciousofficial-8169`, project `mdee-website`, domain `www.mdeelicious.com` and plan badge **Hobby**. Vercel Terms of Service section 4 limits Hobby to personal/non-commercial use. Therefore the currently displayed plan is not suitable for the company website's commercial use. No upgrade, trial, project transfer, billing change, DNS change or deployment was performed.

Source: https://vercel.com/legal/terms (section 4); https://vercel.com/docs/plans

Owner must resolve commercial hosting entitlement separately (for example, proof of an appropriate existing commercial plan/contract, or a separately approved hosting decision). Do not assume that a free static counter removes Vercel commercial-use restrictions, and do not ask the owner repeatedly for a Vercel login that is not needed for local work.

## Release gates

1. Complete Cloudflare OAuth; verify actual company Worker/D1/binding/secret metadata/logging/Free plan.
2. Only then prepare/verify separate locked zero-baseline Production resources under owner authorization and no paid subscription.
3. Resolve Vercel commercial hosting blocker without unauthorized spending or migration.
4. Obtain separate owner approval before push/Preview, merge/deploy official website, or enabling Production counts.

No production readiness claim is warranted while these gates remain open.
