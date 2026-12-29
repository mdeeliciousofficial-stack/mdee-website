# Cloudflare static hosting (hosting-only)

## Local Counter v2 production-preparation draft

The following historical hosting-only baseline describes the original 99-file closure. The uncommitted local preparation branch is based on `4d07f47c911efc7e377325302c09333a495fafc9` and adds only the three counter assets to that closure: **102 source files / 104 output files**, with **16 exact Git-LF variants**. The manifest pins the integrated HTML and assets, not a fabricated original baseline. The production CLI first rejected the unreviewed integration; the refreshed manifest was computed independently from the preserved baseline path set plus three inspected leaf assets, checked against the tracer, and checked against exact Git feature/main blobs. The builder and hosting/Vercel configuration remain unchanged.

Tracked counter mode remains `disabled` with an empty endpoint. This is local preparation only: no commit, push, PR, deployment, Production POST or activation is authorized here. Parent independent review, current browser/Analytics QA and separately approved publication/activation remain gates. The original hosting-only counts and historical verification below do not claim this draft is live.

Baseline: `origin/main` / `70668fedc04390b66ab946debeb3fe8a9326cc8c`.
Branch: `migration/cloudflare-hosting-preview`.

Production alignment target: `main`, through the owner's approved reviewed PR. The official domains are already served by the existing Worker; keep its name `mdeelicious-website-staging`, DNS and nameservers unchanged. This documentation does not itself prove a merge or a successful deployment: verify the PR SHA, Cloudflare production-branch setting and active version after alignment. Visitor Counter production remains disabled and is a separate approval gate.

## Local build and checks

Requires Node.js 22 or later; verified with Node 26.15.1. No npm package or project dependency is needed.

```sh
node --test hosting/tests/build.test.mjs
node hosting/build.mjs
```

The build prints a JSON audit report to stdout (redirect it to a location **outside** this repository for evidence). It never deploys the report. `dist/` and `.wrangler/` are ignored. `hosting/public-manifest.json` pins the reviewed 99-file public allowlist and SHA-256 hashes at the baseline; update it deliberately with an independent dependency audit when website content changes. For 13 text files it additionally pins exact Git LF blob variants because Windows checks them out with CRLF while Linux CI uses LF; no arbitrary normalization is accepted. A simulated LF checkout test verifies both platforms preserve their own source bytes. Both the production build/CLI and tests fail on unreviewed closure additions, removals or changed hashes. The mandatory reviewed manifest is enforced before any output deletion; only its exact primary or LF variant hashes and byte lengths are accepted. The build does not regenerate its own review manifest.

The only entry pages are `index.html`, `home-shop.html`, `recipes.html`, `how-it-works.html`, `our-story.html`, `contact.html`, `mi-goreng-mamak.html`, `nasi-goreng-kampung.html`, and `privacy.html`. The other 90 files are their local asset dependency closure, including CSS imports/URLs, HTML src/href/srcset/inline CSS, and literal local JS asset references. The explicit public metadata asset `asset/og-image.jpg` is also required: six pages use its absolute official-domain URL in OG/Twitter metadata, so it must survive a future domain cutover even though relative HTML attribute tracing does not discover it. HTML and metadata URLs remain unchanged. Other remote resources remain remote and are not fetched, bundled or rewritten. This is a static dependency tracer for the inspected export, not a general JavaScript interpreter; runtime-generated paths or future HTML syntax require a fresh audit.

All 99 original files are copied byte-for-byte. No website HTML, CSS, JavaScript, layout, GA consent code or counter code is edited. Repository files, README, `.git`, `.env`, tests, outputs, internal docs, infra, source maps, templates, screenshots and inactive Webflow pages cannot enter the output. Traversal references, non-regular referenced files and symlinks/junctions fail closed. Only the explicit pages and allowed asset extensions under `asset/` can be copied. Missing/excluded references are reported and cause build/CLI failure, never repaired or silently omitted. The exported read-only `inspect(root)` can produce diagnostic findings without deploying or writing anything. At this baseline there are **zero missing local references and zero excluded references** in the active dependency graph.

Expected output: **101 files** = 99 original public files + hosting-only `_headers` + `_redirects`; 49,960,721 bytes total; largest original asset 3,000,604 bytes. Cloudflare Free limit checks: at most 20,000 files and at most 25 MiB **per asset** (not 25 MiB for the whole site).

The production build first inspects and checks the exact reviewed path set and hashes, then snapshots/re-hashes all source bytes before writing. It only removes the fixed direct child `dist/`, not any caller-supplied path. Output-root junctions/symlinks are rejected; stale files and nested output junctions are removed without following targets. Unreferenced source/private files are untouched and never copied. Invalid inputs leave any previous output untouched and exit nonzero, preventing Wrangler's custom build from proceeding.

## Wrangler configuration and local runtime checks

`wrangler.json` was accepted by Wrangler **4.177.0** with `deploy --dry-run`. Its bundled `config-schema.json` confirms `assets.html_handling: "none"`, `assets.not_found_handling: "none"`, `workers_dev`, `preview_urls`, and `observability.enabled`. There is no Worker entrypoint/code, no bindings (including D1), no account ID and no production counter. The two approved custom-domain routes are exactly `mdeelicious.com` and `www.mdeelicious.com`, enabled with domain previews disabled. Preserve them on future deployments; their presence is not permission to alter DNS. `send_metrics` and observability are disabled.

Use a locally installed Wrangler 4.177.0 CLI or explicitly pin that version when installing tooling **outside this repository**. For example, after installation:

```sh
node /path/to/wrangler/bin/wrangler.js deploy --dry-run --outdir /outside/repository/dry-run
node /path/to/wrangler/bin/wrangler.js dev --local --ip 127.0.0.1 --port 8791 --inspector-port 0 --show-interactive-dev-session=false
# In another shell (POSIX syntax; set the equivalent environment variable on Windows):
MDEE_LOCAL_URL=http://127.0.0.1:8791 node --test --test-concurrency=1 hosting/tests/*.test.mjs
```

Keep `--test-concurrency=1` for the combined suite: build tests replace `dist/`, so running the runtime test concurrently can cause transient local asset 500s while files are being recopied. This does not indicate broken source bytes.

The runtime test refuses non-loopback destinations. It sends synthetic Host headers to the **local** Workers runtime, never requests the official website or sends GA traffic. It checks every original file's response SHA-256 across staging and official host simulations; root routing; real 404 status for unknown/extensionless/private/config paths; and staging-only response headers. Without `MDEE_LOCAL_URL`, the runtime test is explicitly skipped, not silently treated as verified. The build tests execute the unchanged analytics script in a networkless VM with granted consent: staging loads no Google tag/dataLayer, while official origins still initialize. This is not a browser or production GA Realtime test.

### Root and 404 behavior

`html_handling: "none"` preserves existing `.html` URLs but does not resolve `/` to `index.html` automatically. The generated `_redirects` contains **only** `/ /index.html 200`, using Cloudflare's supported relative proxying to serve the unchanged home bytes at `/` without a redirect or custom Worker. Existing `.html` requests stay 200; extensionless `/contact` stays 404. No SPA fallback and no custom 404 HTML are necessary: the native no-Worker missing response is a true empty-body 404. `_headers` and `_redirects` are parsed platform metadata and are not publicly served.

## Search and privacy boundaries

The generated `_headers` applies `X-Robots-Tag: noindex, nofollow` to `:worker.:account.workers.dev`, `:project.pages.dev`, and `:branch.:project.pages.dev`. The Workers pattern covers version-prefixed Worker names as well. The official `mdeelicious.com` / `www.mdeelicious.com` hosts inherit **no** noindex header, and the unchanged active pages contain no noindex directive.

**Noindex is not authentication or access control.** A public staging deployment exposes the intentionally packaged website content and asset bytes to anyone who knows or discovers its URL. Before exposing it, the parent/operator must decide whether the owner's public temporary preview approval is sufficient or an independently verified access gate is needed. No access gate is configured by this packaging. Do not describe a workers.dev URL as private. Do not add credentials or internal material to the asset graph.

The existing `asset/mdee-analytics.js` restricts GA startup to exactly `https://www.mdeelicious.com` and `https://mdeelicious.com` plus opt-in. It remains byte-identical. External Maps/CDN/social resources are unchanged; the GA origin gate is not a claim that staging makes no third-party requests.

## GitHub integration and production alignment

This configuration targets **Workers Static Assets** and keeps the existing Worker name `mdeelicious-website-staging`; Pages settings are not interchangeable with Wrangler Workers options. The initial approved Git connection built only the migration branch. After the separately approved reviewed PR is merged, align the Cloudflare production branch to `main`, keep repository root `/`, build command `node --test hosting/tests/build.test.mjs`, and deploy command `npx wrangler@4.177.0 deploy`. Wrangler runs the pinned packager as its custom build. Read back the repository/branch/commands and verify the deployed merge SHA and original public bytes. Do not change Worker identity, domain routes, DNS, nameservers, plan or counter activation as part of branch alignment. Preserve Vercel's old project for rollback. Root `vercel.json` sets the provider-documented global `git.deploymentEnabled: false` to disable automatic Git deployments for branches containing this configuration; it changes neither project contents nor domains and does not delete/disconnect the project or alter GitHub App permissions. Verify Vercel's resulting commit status after push/merge. Legacy branches predating this file do not inherit it: do not push them to Vercel, and disconnect the project/repository integration separately if an account-wide hard stop is required. GitHub App settings may require the owner's email verification; repository configuration is not evidence that those permissions were changed.

Real edge deployment, live headers, access control, Git integration and provider settings require independent remote readback. Local runtime tests are not evidence of a live deployment. A PR's merge, production-branch selection, Cloudflare build success and official-domain source verification are separate completion checks.

## Official references

- https://developers.cloudflare.com/workers/static-assets/binding/
- https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/
- https://developers.cloudflare.com/workers/static-assets/headers/
- https://developers.cloudflare.com/workers/static-assets/redirects/ (relative proxy status 200)
- https://developers.cloudflare.com/workers/static-assets/ (no-Worker 404 behavior)
- https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- https://developers.cloudflare.com/workers/wrangler/configuration/
