import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from '../infra/visitor-counter/node_modules/miniflare/dist/src/index.js';
const base = new URL('../infra/visitor-counter/', import.meta.url);
const origin = 'http://localhost:4321';
const secret = 'local-public-test-only';
const defaults = { COUNTER_WRITES_ENABLED: 'true', COUNTER_TOKEN: secret, COUNTER_PUBLIC_ENABLED: 'true', COUNTER_ENVIRONMENT: 'qa', COUNTER_ALLOWED_ORIGINS: JSON.stringify([origin]) };
async function setup(t, overrides = {}, persist) {
  const bindings = { ...defaults, ...overrides };
  for (const key of Object.keys(bindings)) if (bindings[key] === undefined) delete bindings[key];
  // Exercise the actual Worker with a D1 query guard, not a replacement handler.
  const original = await readFile(new URL('worker.mjs', base), 'utf8');
  const anchor = 'async fetch(request, env) {';
  assert.equal(original.split(anchor).length - 1, 1, 'SELECT-only instrumentation must match exactly one Worker fetch anchor');
  const source = original.replace(anchor, `async fetch(request, env) {
    if (env.TEST_SELECT_ONLY === 'true') {
      const db = env.DB;
      env = { ...env, DB: {
        prepare(sql) { if (!sql.trimStart().toUpperCase().startsWith('SELECT ')) throw new Error('Non-read query: ' + sql); return db.prepare(sql); },
        batch(statements) { return db.batch(statements); }
      } };
    }
  `);
  const make = () => new Miniflare({ ...convertV4MiniflareOptions({ workers: [{ name: 'public-counter', modules: true, script: source, compatibilityDate: '2026-12-01', d1Databases: ['DB'], bindings }] }), ...(persist ? { resourcePersistencePath: persist } : {}) });
  let mf = make();
  t.after(async () => { await mf.dispose(); if (persist) await rm(persist, { recursive: true, force: true }); });
  let db = await mf.getD1Database('DB');
  const schema = await readFile(new URL('migrations/0001_counter.sql', base), 'utf8');
  for (const sql of schema.split('-- statement-break')) if (sql.trim()) await db.prepare(sql).run();
  return { get db() { return db; }, call: (route = '/public/total', opts = {}) => {
    const { withoutOrigin, ...init } = opts;
    return mf.dispatchFetch(`https://counter.test${route}`, { ...init, headers: { ...(withoutOrigin ? {} : { Origin: origin }), ...init.headers } });
  }, restart: async (active) => { if (active !== undefined) bindings.COUNTER_WRITES_ENABLED = active; await mf.dispose(); mf = make(); db = await mf.getD1Database('DB'); } };
}
const id = '12345678-1234-4123-8123-123456789abc';
const post = (visit = id) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visit }) });
test('private/public GET prepare only SELECT and retain expired receipts with writes active or locked', async t => {
  for (const flag of ['true', 'false']) {
    const f = await setup(t, { COUNTER_WRITES_ENABLED: flag, TEST_SELECT_ONLY: 'true' });
    await f.db.prepare('INSERT INTO receipts(digest,expires_at) VALUES(?,0)').bind('0'.repeat(64)).run();
    const before = (await f.db.prepare('SELECT * FROM receipts').all()).results;
    for (const [route, options] of [
      ['/public/total', {}],
      ['/total', { withoutOrigin: true, headers: { Authorization: `Bearer ${secret}` } }]
    ]) {
      const r = await f.call(route, options);
      assert.equal(r.status, 200, `${route} must not prepare cleanup/write queries (${flag})`);
      assert.deepEqual(await r.json(), { value: 1 });
      assert.deepEqual((await f.db.prepare('SELECT * FROM receipts').all()).results, before);
      assert.equal((await f.db.prepare('SELECT value FROM counter WHERE id=1').first()).value, 1);
    }
  }
});
test('public POST alone prunes bounded expired receipts without resetting aggregate', async t => {
  const f = await setup(t);
  await f.call('/public/visit', post());
  await f.db.batch(Array.from({ length: 101 }, (_, i) => f.db.prepare('INSERT INTO receipts(digest,expires_at) VALUES(?,0)').bind(i.toString(16).padStart(64, '0'))));
  assert.deepEqual(await (await f.call()).json(), { value: 102 });
  assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM receipts WHERE expires_at=0').first()).n, 101);
  assert.deepEqual(await (await f.call('/public/visit', post())).json(), { value: 102 });
  assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM receipts WHERE expires_at=0').first()).n, 1);
  assert.deepEqual(await (await f.call()).json(), { value: 102 });
});
test('read-only flags reject fresh private/public visits without touching D1; reads and preflight remain available', async t => {
  for (const flag of [undefined, 'false', '', 'TRUE', ' true', 'true ', '1', true]) {
    const f = await setup(t, { COUNTER_WRITES_ENABLED: flag });
    const privatePost = { ...post(), withoutOrigin: true, headers: { ...post().headers, Authorization: `Bearer ${secret}` } };
    for (const [route, options] of [['/public/visit', post()], ['/visit', privatePost]]) {
      const r = await f.call(route, options);
      assert.equal(r.status, 423, `flag=${String(flag)} ${route}`);
      assert.equal(await r.text(), '');
      assert.equal(r.headers.get('X-MDEE-Counter-Active'), 'false');
    }
    assert.equal((await f.db.prepare('SELECT value FROM counter WHERE id=1').first()).value, 0);
    assert.equal((await f.db.prepare('SELECT COUNT(*) n FROM receipts').first()).n, 0);
    const total = await f.call();
    assert.deepEqual(await total.json(), { value: 0 });
    assert.equal(total.headers.get('X-MDEE-Counter-Active'), 'false');
    assert.equal(total.headers.get('Access-Control-Expose-Headers'), 'X-MDEE-Counter-Active');
    const preflight = await f.call('/public/visit', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST' } });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('X-MDEE-Counter-Active'), 'false');
    // Locking must not bypass the existing security and validation gates.
    for (const [route, options, status] of [
      ['/public/visit', { ...post(), headers: { ...post().headers, Origin: 'https://evil.test' } }, 403],
      ['/public/visit', { ...post(), headers: { ...post().headers, Authorization: 'Bearer wrong' } }, 403],
      ['/public/visit', {}, 405],
      ['/public/visit', { ...post(), body: '{}' }, 400],
      ['/visit', { ...privatePost, headers: { ...privatePost.headers, Authorization: 'Bearer wrong' } }, 401],
      ['/visit', { ...privatePost, headers: { ...privatePost.headers, Origin: origin } }, 403]
    ]) {
      const denied = await f.call(route, options);
      assert.equal(denied.status, status);
      assert.equal(denied.headers.get('X-MDEE-Counter-Active'), 'false');
    }
    // Missing tables make any attempted cleanup/read/write fail instead of returning 423.
    await f.db.prepare('DROP TABLE receipts').run();
    await f.db.prepare('DROP TABLE counter').run();
    for (const [route, options] of [['/public/visit', post()], ['/visit', privatePost]]) assert.equal((await f.call(route, options)).status, 423);
  }
});
test('public config and origin gates fail closed with environment isolation', async t => {
  for (const overrides of [
    { COUNTER_PUBLIC_ENABLED: 'false' }, { COUNTER_PUBLIC_ENABLED: '' }, { COUNTER_ENVIRONMENT: '' },
    { COUNTER_ALLOWED_ORIGINS: 'invalid' }, { COUNTER_ALLOWED_ORIGINS: '[]' },
    ...['null', 'http://localhost', 'http://127.0.0.1', 'http://localhost:4321/path', 'http://user@localhost:4321', '*', 'https://www.mdeelicious.com', 'https://evil.test', 'http://localhost:80'].map(o => ({ COUNTER_ALLOWED_ORIGINS: JSON.stringify([o]) })),
    { COUNTER_ALLOWED_ORIGINS: JSON.stringify([origin, 'https://mdeelicious.com']) },
    { COUNTER_ENVIRONMENT: 'production', COUNTER_ALLOWED_ORIGINS: JSON.stringify([origin]) },
    ...['0', '1001', '1.2', 'abc', ''].map(n => ({ COUNTER_PUBLIC_REQUESTS_PER_MINUTE: n }))
  ]) {
    const { call } = await setup(t, overrides);
    assert.equal((await call()).status, 503, JSON.stringify(overrides));
  }
  const { call } = await setup(t);
  for (const o of ['', 'null', 'http://127.0.0.1:4321', 'https://mdeelicious.com', 'http://localhost:4322']) {
    const r = await call('/public/total', { headers: { Origin: o } });
    assert.equal(r.status, 403); assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
  }
  assert.equal((await call('/public/total', { withoutOrigin: true })).status, 403);
  const loopback = await setup(t, { COUNTER_ALLOWED_ORIGINS: JSON.stringify(['http://127.0.0.1:4321']) });
  assert.equal((await loopback.call('/public/total', { headers: { Origin: 'http://127.0.0.1:4321' } })).status, 200);
  const prod = await setup(t, { COUNTER_ENVIRONMENT: 'production', COUNTER_ALLOWED_ORIGINS: JSON.stringify(['https://www.mdeelicious.com', 'https://mdeelicious.com']) });
  assert.equal((await prod.call()).status, 403);
  for (const o of ['https://www.mdeelicious.com', 'https://mdeelicious.com']) assert.equal((await prod.call('/public/total', { headers: { Origin: o } })).status, 200);
});
test('public rejects authorization and invalid requests with CORS but no payload', async t => {
  const { call } = await setup(t);
  for (const [route, options, status] of [
    ['/public/total', { headers: { Authorization: `Bearer ${secret}` } }, 403],
    ['/public/total?', {}, 400], ['/public/total?x=1', {}, 400], ['/public/reset', {}, 404],
    ['/public/total', { method: 'POST', body: '{}' }, 405], ['/public/visit', {}, 405],
    ['/public/visit', { ...post(), body: '{}' }, 400], ['/public/visit', { ...post(), body: ' '.repeat(1025) }, 413],
    ['/public/visit', { method: 'POST', body: '{}' }, 415],
    ['/public/visit', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'DELETE' } }, 405],
    ['/public/visit', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' } }, 403],
    ['/public/total', { method: 'OPTIONS' }, 405]
  ]) {
    const r = await call(route, options); assert.equal(r.status, status, route + JSON.stringify(options));
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), origin); assert.equal(await r.text(), '');
  }
});
test('bounded isolate throttle returns 429 before D1 and does not throttle private routes', async t => {
  const { call, db } = await setup(t, { COUNTER_PUBLIC_REQUESTS_PER_MINUTE: '1' });
  assert.equal((await call('/public/visit', post())).status, 200);
  await db.prepare('DROP TABLE receipts').run();
  const r = await call('/public/visit', post('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'));
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(await r.text(), '');
  const privateResponse = await call('/total', { withoutOrigin: true, headers: { Authorization: `Bearer ${secret}` } });
  assert.equal(privateResponse.status, 200, 'Private GET is unthrottled and reads only counter, not the missing receipts table');
  assert.deepEqual(await privateResponse.json(), { value: 1 });
});
test('shared private/public aggregate, hashed dedup, safe integer guard and restart persistence', async t => {
  const persist = await mkdtemp(path.join(process.env.TMPDIR, 'public-counter-'));
  const fixture = await setup(t, {}, persist);
  const { call, restart } = fixture;
  assert.equal((await call('/public/visit', post())).status, 200);
  const duplicates = await Promise.all(Array.from({ length: 10 }, () => call('/public/visit', post(id.toUpperCase()))));
  assert.ok(duplicates.every(r => r.status === 200));
  const rows = (await fixture.db.prepare('SELECT * FROM receipts').all()).results;
  assert.equal(rows.length, 1); assert.match(rows[0].digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['digest', 'expires_at']);
  // A separate request without Origin exercises the actual original private route.
  const privateCall = async (route, opts = {}) => {
    const headers = { Authorization: `Bearer ${secret}`, ...opts.headers };
    return call(route, { ...opts, headers, withoutOrigin: true });
  };
  assert.equal((await call('/total', { withoutOrigin: true })).status, 401);
  assert.deepEqual(await (await privateCall('/total')).json(), { value: 1 });
  assert.deepEqual(await (await privateCall('/visit', post())).json(), { value: 1 });
  assert.deepEqual(await (await privateCall('/visit', post('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'))).json(), { value: 2 });
  await restart();
  assert.deepEqual(await (await call()).json(), { value: 2 });
  assert.deepEqual(await (await call('/public/visit', post())).json(), { value: 2 });
  await fixture.db.prepare('UPDATE counter SET value=9007199254740991').run();
  assert.equal((await call('/public/visit', post('bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'))).status, 503);
});
test('default throttle allows 120 aggregate requests and preflights consume budget', async t => {
  const { call } = await setup(t);
  const responses = await Promise.all(Array.from({ length: 120 }, (_, i) => i % 2 ? call() : call('/public/total', { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'GET' } })));
  assert.ok(responses.every(r => r.status === 200 || r.status === 204));
  assert.equal((await call()).status, 429);
});
test('anonymous public total and narrow preflight CORS', async t => {
  const { call } = await setup(t, { COUNTER_TOKEN: '' });
  const r = await call();
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { value: 0 });
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(r.headers.get('Vary'), 'Origin');
  assert.equal(r.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
  for (const [route, method, headers] of [['/public/total', 'GET', ''], ['/public/visit', 'POST', 'content-type']]) {
    const p = await call(route, { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': method, ...(headers ? { 'Access-Control-Request-Headers': headers } : {}) } });
    assert.equal(p.status, 204);
    assert.equal(p.headers.get('Access-Control-Allow-Methods'), method);
    assert.equal(p.headers.get('Access-Control-Allow-Headers'), headers || null);
    assert.equal(p.headers.get('Access-Control-Allow-Origin'), origin);
  }
});
