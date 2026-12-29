import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from '../infra/visitor-counter/node_modules/miniflare/dist/src/index.js';
const base = new URL('../infra/visitor-counter/', import.meta.url);
const secret = 'local-test-only-not-a-production-secret';
async function setup(t, bindings = { COUNTER_TOKEN: secret, COUNTER_WRITES_ENABLED: 'true' }) {
  const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ name: 'counter', modules: true, scriptPath: new URL('worker.mjs', base).pathname.replace(/^\/([A-Za-z]:)/, '$1'), compatibilityDate: '2026-12-01', d1Databases: ['DB'], bindings }] }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('DB');
  const schema = await readFile(new URL('migrations/0001_counter.sql', base), 'utf8');
  // D1 exec splits newlines; prepare executes each complete SQL statement including trigger bodies.
  for (const sql of schema.split('-- statement-break')) if (sql.trim()) await db.prepare(sql).run();
  return { mf, db, schema };
}
function req(mf, path = '/total', options = {}) {
  return mf.dispatchFetch(`https://counter.test${path}`, { ...options, headers: { Authorization: `Bearer ${secret}`, ...options.headers } });
}
function visit(mf, id = '12345678-1234-4123-8123-123456789abc') {
  return req(mf, '/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visit: id }) });
}
test('aggregate starts at zero; persisted atomic receipt counts one visit', async t => {
  const { mf, db } = await setup(t);
  assert.deepEqual(await (await req(mf)).json(), { value: 0 });
  const response = await visit(mf);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { value: 1 });
  assert.equal((await db.prepare('SELECT value FROM counter WHERE id=1').first()).value, 1);
});
test('parallel duplicate receipts deduplicate; distinct UUIDs increment and only digests persist', async t => {
  const { mf, db, schema } = await setup(t);
  const responses = await Promise.all(Array.from({ length: 20 }, () => visit(mf)));
  assert.ok(responses.every(r => r.status === 200));
  assert.deepEqual(await (await req(mf)).json(), { value: 1 });
  assert.deepEqual(await (await visit(mf, 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa')).json(), { value: 2 });
  const receipts = await db.prepare('SELECT * FROM receipts').all();
  assert.equal(receipts.results.length, 2);
  for (const r of receipts.results) {
    assert.deepEqual(Object.keys(r).sort(), ['digest', 'expires_at']);
    assert.match(r.digest, /^[a-f0-9]{64}$/);
    assert.ok(r.expires_at > Date.now()/1000 + 172790);
  }
  for (const sql of schema.split('-- statement-break')) if (sql.trim()) await db.prepare(sql).run();
  assert.deepEqual(await (await req(mf)).json(), { value: 2 });
});
test('fail-closed secret, authorization, browser-origin rejection, strict route and body validation', async t => {
  const { mf } = await setup(t);
  for (const [path, opts, expected] of [
    ['/total', { headers: { Authorization: '' } }, 401],
    ['/total', { headers: { Authorization: 'Bearer wrong' } }, 401],
    ['/total', { headers: { Origin: 'https://shop.test' } }, 403],
    ['/total?x=1', {}, 400], ['/reset', {}, 404],
    ['/total', { method: 'POST' }, 405], ['/visit', {}, 405],
    ['/visit', { method: 'OPTIONS' }, 405],
    ['/visit', { method: 'POST', body: '{}' }, 415],
    ...['{}','null','[]','{"visit":"bad"}','{"visit":"12345678-1234-1123-8123-123456789abc"}','{"visit":"12345678-1234-4123-8123-123456789abc","extra":1}','{'].map(body => ['/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, 400]),
    ['/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ' '.repeat(1025) }, 413]
  ]) {
    const r = await req(mf, path, opts);
    assert.equal(r.status, expected, `${path}: ${opts.body || opts.method || 'GET'}`);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(r.headers.get('Cache-Control'), 'private, no-store');
  }
  assert.deepEqual(await (await req(mf)).json(), { value: 0 });
  const missing = await setup(t, {});
  assert.equal((await req(missing.mf)).status, 503);
});
test('expiry allows a new count; pruning is bounded and aggregate survives', async t => {
  const { mf, db } = await setup(t);
  await visit(mf);
  await db.prepare('UPDATE receipts SET expires_at=0').run();
  await visit(mf);
  assert.deepEqual(await (await req(mf)).json(), { value: 2 });
  await db.batch(Array.from({ length: 300 }, (_, i) => db.prepare('INSERT INTO receipts(digest,expires_at) VALUES(?,0)').bind(i.toString(16).padStart(64,'0'))));
  await req(mf);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM receipts WHERE expires_at=0').first()).n, 300, 'GET retains expired receipts');
  await visit(mf); // Duplicate POST may prune, but must not increment/reset the aggregate.
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM receipts WHERE expires_at=0').first()).n, 200);
  assert.deepEqual(await (await req(mf)).json(), { value: 302 });
});
test('safe-integer ceiling fails closed and rolls receipt insertion back', async t => {
  const { mf, db } = await setup(t);
  await db.prepare('UPDATE counter SET value=9007199254740991').run();
  assert.equal((await visit(mf)).status, 503);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM receipts').first()).n, 0);
  assert.deepEqual(await (await req(mf)).json(), { value: Number.MAX_SAFE_INTEGER });
});
test('uppercase UUID retry deduplicates and body byte limit works without Content-Length', async t => {
  const { mf } = await setup(t);
  await visit(mf);
  assert.deepEqual(await (await visit(mf, '12345678-1234-4123-8123-123456789ABC')).json(), { value: 1 });
  const stream = new ReadableStream({ start(controller) {
    controller.enqueue(new TextEncoder().encode(' '.repeat(600)));
    controller.enqueue(new TextEncoder().encode(' '.repeat(425)));
    controller.close();
  } });
  assert.equal((await req(mf, '/visit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: stream, duplex: 'half' })).status, 413);
  assert.deepEqual(await (await req(mf)).json(), { value: 1 });
});
export { setup, req, visit };
