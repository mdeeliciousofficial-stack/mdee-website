const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function response(status, value) {
  return new Response(value === undefined ? null : JSON.stringify({ value }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
async function hash(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
async function readVisit(request) {
  if ((request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() !== 'application/json') throw 415;
  const declared = request.headers.get('Content-Length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > 1024)) throw 413;
  if (!request.body) throw 400;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) { await reader.cancel(); throw 413; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let body;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw 400; }
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || typeof body.visit !== 'string' || !UUID_V4.test(body.visit)) throw 400;
  return body.visit.toLowerCase();
}
// CORS is not authentication: callers outside browsers can forge Origin.
function publicConfig(env) {
  if (env.COUNTER_PUBLIC_ENABLED !== 'true' || !['qa', 'production'].includes(env.COUNTER_ENVIRONMENT)) throw 503;
  const origins = JSON.parse(env.COUNTER_ALLOWED_ORIGINS);
  if (!Array.isArray(origins) || !origins.length || origins.length > 32 || new Set(origins).size !== origins.length) throw 503;
  for (const origin of origins) {
    if (typeof origin !== 'string') throw 503;
    const url = new URL(origin);
    if (url.origin !== origin) throw 503;
    if (env.COUNTER_ENVIRONMENT === 'production') {
      if (!['https://www.mdeelicious.com', 'https://mdeelicious.com'].includes(origin)) throw 503;
    } else if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1'].includes(url.hostname) || !url.port) throw 503;
  }
  const raw = env.COUNTER_PUBLIC_REQUESTS_PER_MINUTE ?? '120';
  if (typeof raw !== 'string' || !/^[1-9]\d{0,3}$/.test(raw) || Number(raw) > 1000) throw 503;
  return { origins, limit: Number(raw) };
}
// Constant-size, per-isolate fixed window only; resets on restart and is neither
// global nor bot-proof. No IP, user-agent, per-client keys, bindings or logging.
let publicWindow = -1;
let publicRequests = 0;
function allowPublicRequest(limit) {
  const minute = Math.floor(Date.now() / 60000);
  if (minute !== publicWindow) { publicWindow = minute; publicRequests = 0; }
  if (publicRequests >= limit) return false;
  publicRequests++;
  return true;
}
export default {
  async fetch(request, env) {
    const result = await handle(request, env);
    result.headers.set('X-MDEE-Counter-Active', env.COUNTER_WRITES_ENABLED === 'true' ? 'true' : 'false');
    return result;
  }
};
async function handle(request, env, publicRequest = false) {
    if (new URL(request.url).pathname.startsWith('/public/')) {
      let config;
      try { config = publicConfig(env); } catch { return response(503); }
      const origin = request.headers.get('Origin');
      if (!origin || !config.origins.includes(origin)) return response(403);
      const finish = result => {
        result.headers.set('Access-Control-Allow-Origin', origin);
        result.headers.set('Vary', 'Origin');
        result.headers.set('Access-Control-Expose-Headers', 'X-MDEE-Counter-Active');
        return result;
      };
      if (!allowPublicRequest(config.limit)) return finish(response(429));
      if (request.headers.has('Authorization')) return finish(response(403));
      const url = new URL(request.url);
      if (url.search || url.href.includes('?')) return finish(response(400));
      if (!['/public/total', '/public/visit'].includes(url.pathname)) return finish(response(404));
      const method = url.pathname === '/public/total' ? 'GET' : 'POST';
      if (request.method === 'OPTIONS') {
        if (request.headers.get('Access-Control-Request-Method') !== method) return finish(response(405));
        const headers = request.headers.get('Access-Control-Request-Headers');
        if (headers !== null && (!headers.trim() || headers.split(',').some(h => method !== 'POST' || h.trim().toLowerCase() !== 'content-type'))) return finish(response(403));
        if (request.body) return finish(response(400));
        const result = response(204);
        result.headers.set('Access-Control-Allow-Methods', method);
        if (method === 'POST') result.headers.set('Access-Control-Allow-Headers', 'content-type');
        return finish(result);
      }
      if (request.method !== method) return finish(response(405));
      url.pathname = url.pathname.slice(7);
      return finish(await handle(new Request(url, request), env, true));
    }
    try {
      if (!env.DB) return response(503);
      if (!publicRequest) {
        if (typeof env.COUNTER_TOKEN !== 'string' || !env.COUNTER_TOKEN.trim()) return response(503);
        const [a,b] = await Promise.all([hash(request.headers.get('Authorization') || ''), hash(`Bearer ${env.COUNTER_TOKEN}`)]);
        if (!crypto.subtle.timingSafeEqual(a,b)) return response(401);
        if (request.headers.has('Origin') || request.headers.has('Sec-Fetch-Site')) return response(403);
      }
      const url = new URL(request.url);
      if (url.search || url.href.includes('?')) return response(400);
      if (!['/total', '/visit'].includes(url.pathname)) return response(404);
      if (request.method !== (url.pathname === '/total' ? 'GET' : 'POST')) return response(405);
      let digest;
      if (url.pathname === '/visit') digest = Array.from(await hash(await readVisit(request)), b => b.toString(16).padStart(2, '0')).join('');
      if (digest && env.COUNTER_WRITES_ENABLED !== 'true') return response(423);
      const now = Math.floor(Date.now()/1000);
      const statements = [];
      if (digest) {
        // Cleanup is a write: GET must never prune receipts, even while active.
        statements.push(env.DB.prepare('DELETE FROM receipts WHERE digest IN (SELECT digest FROM receipts WHERE expires_at <= ? ORDER BY expires_at, digest LIMIT 100)').bind(now));
        statements.push(env.DB.prepare('DELETE FROM receipts WHERE digest=? AND expires_at <= ?').bind(digest, now));
        statements.push(env.DB.prepare('INSERT INTO receipts(digest,expires_at) VALUES(?,?) ON CONFLICT(digest) DO NOTHING').bind(digest, now + 172800));
      }
      statements.push(env.DB.prepare('SELECT value FROM counter WHERE id=1'));
      const rows = await env.DB.batch(statements);
      const value = rows.at(-1).results[0]?.value;
      if (!Number.isSafeInteger(value) || value < 0) return response(503);
      return response(200, value);
    } catch (error) { return response([400,413,415].includes(error) ? error : 503); }
}
