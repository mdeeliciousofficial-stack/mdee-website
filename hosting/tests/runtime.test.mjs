// Run against local Wrangler only. Never visits the real official domain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const base = process.env.MDEE_LOCAL_URL;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function request(host, target) {
  const url = new URL(target, base);
  assert(['127.0.0.1', 'localhost'].includes(url.hostname), 'Local emulation only');
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers: { Host: host } }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.setTimeout(10000, () => req.destroy(new Error('Local runtime timeout')));
    req.on('error', reject);
  });
}

test('real local Workers runtime: all public bytes, staging/official headers, root, missing/private 404', { skip: !base }, async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'hosting/public-manifest.json')));
  const hosts = ['mdeelicious-website-staging.account.workers.dev', 'abc-mdeelicious-website-staging.account.workers.dev', 'mdee.pages.dev', 'branch.mdee.pages.dev', 'www.mdeelicious.com', 'mdeelicious.com'];
  for (const host of hosts) {
    for (const entry of manifest.files) {
      const response = await request(host, '/' + entry.path.split('/').map(encodeURIComponent).join('/'));
      assert.equal(response.status, 200, host + '/' + entry.path);
      const allowed = [entry.sha256, ...manifest.gitLfFiles.filter(v => v.path === entry.path).map(v => v.sha256)];
      assert(allowed.includes(createHash('sha256').update(response.body).digest('hex')), entry.path);
      assert.equal(response.headers['x-robots-tag'], host.endsWith('mdeelicious.com') ? undefined : 'noindex, nofollow', host);
    }
    const home = await request(host, '/');
    assert.equal(home.status, 200);
    const homeHash = createHash('sha256').update(home.body).digest('hex');
    assert([...manifest.files, ...manifest.gitLfFiles].filter(f => f.path === 'index.html').some(f => f.sha256 === homeHash));
    for (const target of ['/missing-page', '/contact', '/README.md', '/.git/config', '/.env', '/outputs/anything.xlsx', '/tests/analytics_full.py', '/infra/private.js', '/utility-pages/style-guide.html', '/asset/story/README.md', '/_headers', '/_redirects', '/hosting/public-manifest.json', '/wrangler.json']) {
      const response = await request(host, target);
      assert.equal(response.status, 404, host + target);
      assert.equal(response.headers['x-robots-tag'], host.endsWith('mdeelicious.com') ? undefined : 'noindex, nofollow', host + target);
    }
  }
});
