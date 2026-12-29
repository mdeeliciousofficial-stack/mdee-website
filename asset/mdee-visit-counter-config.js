/* Public configuration only: never put credentials or server tokens here.
 * Load before mdee-visit-counter.js. Disabled means no request/session claim.
 * QA: mode 'qa', endpoint https://mdee-visits-qa.mdeeliciousofficial.workers.dev
 *     on loopback pages only; local http://localhost:<port> or
 *     http://127.0.0.1:<port> endpoints are permitted for Miniflare integration.
 * Production requires a separately approved activation and the exact planned
 * base https://mdee-visits.mdeeliciousofficial.workers.dev on the two official
 * HTTPS website origins. That future Worker is not provisioned by this file.
 * Endpoint is a base only: no trailing slash, path, query, fragment or login.
 */
window.MDEE_VISITS_CONFIG = Object.freeze({mode:'production',endpoint:'https://mdee-visits.mdeeliciousofficial.workers.dev'});
