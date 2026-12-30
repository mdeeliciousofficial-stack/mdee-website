import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
test('packages exactly the active pages and dependency closure without changing bytes', async () => {
  const { build, PAGES } = await import('../build.mjs');
  const report = build(root);
  assert.deepEqual(PAGES, ['index.html', 'home-shop.html', 'recipes.html', 'how-it-works.html', 'our-story.html', 'contact.html', 'mi-goreng-mamak.html', 'nasi-goreng-kampung.html', 'privacy.html']);
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.relative(path.join(root, 'dist'), path.join(dir, e.name)).replaceAll('\\', '/')]);
  assert.deepEqual(walk(path.join(root, 'dist')).sort(), [...report.files.map(f => f.path), '_headers', '_redirects'].sort());
  for (const f of report.files) assert.deepEqual(fs.readFileSync(path.join(root, 'dist', f.path)), fs.readFileSync(path.join(root, f.path)), f.path);
  assert(!report.files.some(f => /(?:README|tests|outputs|infra|\.env|\.map|template|screenshot)/i.test(f.path)));
  assert(report.files.every(f => PAGES.includes(f.path) || f.path.startsWith('asset/')));
});

test('actual active source has no excluded or missing dependencies', async () => {
  const { build } = await import('../build.mjs');
  const report = build(root);
  assert.deepEqual(report.excluded, []);
  assert.deepEqual(report.missing, []);
});

test('pinned baseline allowlist, SHA-256 hashes and Free limits', async () => {
  const { build } = await import('../build.mjs');
  const report = build(root);
  const baseline = JSON.parse(fs.readFileSync(path.join(root, 'hosting/public-manifest.json')));
  assert.equal(baseline.sourceCommit, '4d07f47c911efc7e377325302c09333a495fafc9');
  assert.equal(baseline.gitLfFiles.length, 17, 'pin Git LF checkout variants for cross-platform CI');
  const expected = baseline.files.map(f => {
    const actual = report.files.find(item => item.path === f.path);
    return baseline.gitLfFiles.find(variant => variant.path === f.path && variant.sha256 === actual?.sha256) || f;
  });
  assert.deepEqual(report.files, expected);
  assert.equal(report.sourceFiles, 109);
  assert.equal(report.outputFiles, 111);
  assert(report.outputFiles < 20000);
  assert(report.maxAssetBytes <= 25 * 1024 * 1024);
  for (const file of report.files) assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root, 'dist', file.path))).digest('hex'), file.sha256);
});

test('Vercel automatic Git deployments are disabled without publishing its configuration', async () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json')));
  assert.deepEqual(config, { $schema: 'https://openapi.vercel.sh/vercel.json', git: { deploymentEnabled: false } });
  const { build } = await import('../build.mjs');
  const report = build(root);
  assert(!report.files.some(f => f.path === 'vercel.json'));
  assert(!fs.existsSync(path.join(root, 'dist/vercel.json')));
});

test('Wrangler config is assets only with both approved production custom domains and no bindings', () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'wrangler.json')));
  assert.deepEqual(config, {
    name: 'mdeelicious-website-staging', compatibility_date: '2026-12-17',
    workers_dev: true, preview_urls: true, send_metrics: false,
    observability: { enabled: false },
    assets: { directory: './dist', html_handling: 'none', not_found_handling: 'none' },
    routes: [
      { pattern: 'mdeelicious.com', zone_name: 'mdeelicious.com', custom_domain: true, enabled: true, previews_enabled: false },
      { pattern: 'www.mdeelicious.com', zone_name: 'mdeelicious.com', custom_domain: true, enabled: true, previews_enabled: false }
    ],
    build: { command: 'node hosting/build.mjs' }
  });
});

function fixture(t) {
  const scratch = process.env.TMPDIR || (process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'hermes/cache/scratch')
    : path.join(root, '.wrangler/hosting-test-scratch'));
  fs.mkdirSync(scratch, { recursive: true });
  const dir = fs.mkdtempSync(path.join(scratch, 'mdee-hosting-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['index', 'home-shop', 'recipes', 'how-it-works', 'our-story', 'contact', 'mi-goreng-mamak', 'nasi-goreng-kampung', 'privacy']) fs.writeFileSync(path.join(dir, name + '.html'), '<!doctype html>');
  fs.mkdirSync(path.join(dir, 'asset'));
  fs.writeFileSync(path.join(dir, 'asset/og-image.jpg'), 'FIXTURE OG');
  return dir;
}

test('unquoted HTML dependencies are traced, including recursive CSS import/font and JS asset literals', async t => {
  const { build } = await import('../build.mjs');
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, 'index.html'), '<link href=asset/base.css><img srcset="asset/a.png 1x, asset/b.png 2x"><script src="asset/script.js"></script>');
  fs.writeFileSync(path.join(dir, 'asset/base.css'), '@import "extra.css"; body{background:url("a.png")}');
  fs.writeFileSync(path.join(dir, 'asset/extra.css'), '@font-face{src:url(font.woff2)}');
  fs.writeFileSync(path.join(dir, 'asset/script.js'), 'const x="/asset/c.png";');
  for (const name of ['a.png', 'b.png', 'c.png', 'font.woff2']) fs.writeFileSync(path.join(dir, 'asset', name), name);
  pinFixture(dir);
  assert.deepEqual(build(dir).files.filter(f => f.path.startsWith('asset/')).map(f => f.path), ['asset/a.png', 'asset/b.png', 'asset/base.css', 'asset/c.png', 'asset/extra.css', 'asset/font.woff2', 'asset/og-image.jpg', 'asset/script.js']);
});

test('private files, templates, screenshots and maps are never copied even when referenced', async t => {
  const { build, inspect } = await import('../build.mjs');
  const dir = fixture(t);
  const denied = ['README.md', '.env', 'infra/private.js', 'outputs/private.png', 'tests/private.js', 'utility-pages/style-guide.html', 'asset/private.map', 'asset/screenshot.png', 'asset/template.png', 'asset/docs/private.js', 'asset/.env', 'asset/README.js'];
  for (const name of denied) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), 'PRIVATE'); }
  fs.writeFileSync(path.join(dir, 'index.html'), denied.map(f => `<a href="${f}">x</a>`).join(''));
  const report = inspect(dir);
  assert.throws(() => build(dir), /Missing\/excluded/);
  assert(!fs.existsSync(path.join(dir, 'dist')));
  assert.equal(report.sourceFiles, 10);
  assert.equal(report.excluded.length, denied.length);
});

test('literal, percent-encoded and backslash traversal fail closed before copying', async t => {
  const { build } = await import('../build.mjs');
  const dir = fixture(t);
  for (const bad of ['../secret.png', '/asset/../../secret.png', '%2e%2e/secret.png', '/asset/%2e%2e/secret.png', 'asset%5csecret.png', 'asset/%00.png']) {
    fs.writeFileSync(path.join(dir, 'index.html'), `<img src="${bad}">`);
    assert.throws(() => build(dir), /traversal|Unsafe/);
    assert(!fs.existsSync(path.join(dir, 'dist')));
  }
});

test('source and output directory junctions/symlinks are rejected without touching target', async t => {
  const { build } = await import('../build.mjs');
  const dir = fixture(t), outside = fixture(t);
  fs.mkdirSync(path.join(dir, 'asset/linked'));
  fs.rmdirSync(path.join(dir, 'asset/linked'));
  fs.writeFileSync(path.join(outside, 'secret.png'), 'PRIVATE');
  fs.symlinkSync(outside, path.join(dir, 'asset/linked'), 'junction');
  fs.writeFileSync(path.join(dir, 'index.html'), '<img src="asset/linked/secret.png">');
  assert.throws(() => build(dir), /Symlink/);
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
  fs.rmSync(path.join(dir, 'asset/linked'), { recursive: true, force: true });
  pinFixture(dir);
  fs.symlinkSync(outside, path.join(dir, 'dist'), 'junction');
  assert.throws(() => build(dir), /Symlink/);
  assert.equal(fs.readFileSync(path.join(outside, 'secret.png'), 'utf8'), 'PRIVATE');
});

test('missing existing-source references are reported without invented replacements', async t => {
  const { build, inspect } = await import('../build.mjs');
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, 'index.html'), '<img src="asset/missing.png">');
  const report = inspect(dir);
  assert.throws(() => build(dir), /Missing\/excluded/);
  assert.deepEqual(report.missing, [{ from: 'index.html', reference: 'asset/missing.png', target: 'asset/missing.png' }]);
  assert(!fs.existsSync(path.join(dir, 'dist/asset/missing.png')));
});

test('over-25-MiB assets and missing required pages are rejected', async t => {
  const { build } = await import('../build.mjs');
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, 'index.html'), '<img src="asset/large.png">');
  fs.writeFileSync(path.join(dir, 'asset/large.png'), Buffer.alloc(25 * 1024 * 1024 + 1));
  assert.throws(() => build(dir), /25 MiB/);
  fs.unlinkSync(path.join(dir, 'privacy.html'));
  fs.writeFileSync(path.join(dir, 'index.html'), '');
  assert.throws(() => build(dir), /Required page missing/);
});

test('staging host header rules never match official domains; root uses one explicit proxy', async () => {
  const { HEADERS, REDIRECTS } = await import('../build.mjs');
  assert.equal(REDIRECTS, '/ /index.html 200\n');
  const patterns = HEADERS.split('\n').filter(line => line.startsWith('https://'));
  const matches = url => patterns.some(pattern => new RegExp('^' + pattern.replace(/[.]/g, '\\.').replace(/:[a-z]+/g, '[^./]+').replace(/\*/g, '.*') + '$').test(url));
  for (const host of ['mdeelicious-website-staging.account.workers.dev', 'abc-mdeelicious-website-staging.account.workers.dev', 'mdee.pages.dev', 'branch.mdee.pages.dev']) assert(matches('https://' + host + '/index.html'));
  for (const host of ['www.mdeelicious.com', 'mdeelicious.com', 'evilworkers.dev', 'pages.dev.evil.test']) assert(!matches('https://' + host + '/index.html'));
});

test('unchanged analytics script cannot load GA on staging even with previously granted consent', () => {
  const script = fs.readFileSync(path.join(root, 'dist/asset/mdee-analytics.js'), 'utf8');
  for (const origin of ['https://mdeelicious-website-staging.account.workers.dev', 'https://abc-mdeelicious-website-staging.account.workers.dev', 'https://mdee.pages.dev', 'https://branch.mdee.pages.dev', 'https://www.mdeelicious.com', 'https://mdeelicious.com']) {
    const appended = [];
    const element = { setAttribute() {}, querySelectorAll() { return []; }, scrollIntoView() {}, querySelector() { return { focus() {} }; } };
    const context = { location: { origin, pathname: '/', hostname: new URL(origin).hostname }, localStorage: { getItem: () => JSON.stringify({ version: 1, choice: 'granted', expires: Date.now() + 60000 }) },
      document: { createElement: () => ({ ...element }), querySelector: () => null, querySelectorAll: () => [], body: { prepend() {} }, head: { appendChild: x => appended.push(x) }, addEventListener() {}, cookie: '', referrer: '' },
      history: { pushState() {}, replaceState() {} }, addEventListener() {}, URL, console };
    context.window = context;
    vm.runInNewContext(script, context);
    assert.equal(appended.length, ['https://www.mdeelicious.com', 'https://mdeelicious.com'].includes(origin) ? 1 : 0, origin);
    if (!origin.endsWith('mdeelicious.com')) assert.equal(context.dataLayer, undefined);
  }
});


test('Linux-style LF checkout also preserves bytes and matches pinned LF variants', async t => {
  const { build } = await import('../build.mjs');
  const dir = fixture(t);
  const baseline = JSON.parse(fs.readFileSync(path.join(root, 'hosting/public-manifest.json')));
  for (const file of baseline.files) {
    const source = fs.readFileSync(path.join(root, file.path));
    const variant = baseline.gitLfFiles.find(v => v.path === file.path);
    const bytes = variant ? Buffer.from(source.toString('utf8').replaceAll('\r\n', '\n')) : source;
    fs.mkdirSync(path.dirname(path.join(dir, file.path)), { recursive: true });
    fs.writeFileSync(path.join(dir, file.path), bytes);
  }
  fs.mkdirSync(path.join(dir, 'hosting'), { recursive: true });
  fs.copyFileSync(path.join(root, 'hosting/public-manifest.json'), path.join(dir, 'hosting/public-manifest.json'));
  const report = build(dir);
  assert.deepEqual(report.files, baseline.files.map(f => baseline.gitLfFiles.find(v => v.path === f.path) || f));
  for (const file of report.files) assert.deepEqual(fs.readFileSync(path.join(dir, file.path)), fs.readFileSync(path.join(dir, 'dist', file.path)));
  fs.copyFileSync(path.join(root, 'hosting/build.mjs'), path.join(dir, 'hosting/build.mjs'));
  const cli = spawnSync(process.execPath, [path.join(dir, 'hosting/build.mjs')], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout).files, report.files);
});

test('absolute official OG/Twitter metadata image is deployed with exact source bytes', async () => {
  const { build } = await import('../build.mjs');
  const report = build(root);
  assert(report.files.some(file => file.path === 'asset/og-image.jpg'));
  assert.deepEqual(fs.readFileSync(path.join(root, 'dist/asset/og-image.jpg')), fs.readFileSync(path.join(root, 'asset/og-image.jpg')));
});

function pinFixture(dir) {
  const walk = folder => fs.readdirSync(folder, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'hosting' || e.name === 'dist' ? [] : walk(path.join(folder, e.name))) : [path.join(folder, e.name)]);
  const files = walk(dir).map(filename => { const bytes = fs.readFileSync(filename); return { path: path.relative(dir, filename).replaceAll('\\', '/'), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }; });
  fs.mkdirSync(path.join(dir, 'hosting'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'hosting/public-manifest.json'), JSON.stringify({ sourceCommit: 'fixture', files, gitLfFiles: [] }));
}

test('production build rejects changed hashes, unseen additions, removals and absent manifest before touching output', async t => {
  const { build } = await import('../build.mjs');
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, 'asset/og-image.jpg'), 'OG');
  pinFixture(dir);
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'dist/sentinel'), 'KEEP UNTIL VALIDATED');
  fs.writeFileSync(path.join(dir, 'privacy.html'), 'altered existing reviewed content');
  assert.throws(() => build(dir), /reviewed|manifest|hash/i);
  assert.equal(fs.readFileSync(path.join(dir, 'dist/sentinel'), 'utf8'), 'KEEP UNTIL VALIDATED');
  fs.writeFileSync(path.join(dir, 'privacy.html'), '<!doctype html>');
  fs.writeFileSync(path.join(dir, 'index.html'), '<img src="asset/new-public.png">');
  fs.writeFileSync(path.join(dir, 'asset/new-public.png'), 'UNREVIEWED');
  assert.throws(() => build(dir), /reviewed|manifest|allowlist/i);
  assert(!fs.existsSync(path.join(dir, 'dist/asset/new-public.png')));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
  const file = path.join(dir, 'hosting/public-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file));
  manifest.files.push({ path: 'asset/not-in-closure.png', bytes: 0, sha256: '0'.repeat(64) });
  fs.writeFileSync(file, JSON.stringify(manifest));
  assert.throws(() => build(dir), /reviewed|manifest|allowlist/i);
  fs.unlinkSync(file);
  assert.throws(() => build(dir), /manifest/i);
});

test('CLI exits nonzero on missing/excluded references or an unreviewed hash, never publishing partial output', t => {
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, 'asset/og-image.jpg'), 'OG');
  pinFixture(dir);
  fs.copyFileSync(path.join(root, 'hosting/build.mjs'), path.join(dir, 'hosting/build.mjs'));
  for (const html of ['<img src="asset/missing.png">', '<a href=".env">private</a>', 'changed public content']) {
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    const result = spawnSync(process.execPath, [path.join(dir, 'hosting/build.mjs')], { encoding: 'utf8' });
    assert.notEqual(result.status, 0, html);
    assert.match(result.stderr, /missing|excluded|reviewed|manifest/i);
    assert(!fs.existsSync(path.join(dir, 'dist')));
  }
});

test('validated build deletes only fixed dist and leaves unreferenced sources/private files untouched', async t => {
  const { build } = await import('../build.mjs');
  const dir = fixture(t);
  fs.writeFileSync(path.join(dir, 'asset/og-image.jpg'), 'OG');
  pinFixture(dir);
  fs.writeFileSync(path.join(dir, 'private-note.txt'), 'NEVER DELETE OR COPY');
  fs.mkdirSync(path.join(dir, 'dist/nested'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'dist/nested/stale-secret.txt'), 'STALE');
  const outside = fixture(t);
  fs.writeFileSync(path.join(outside, 'must-survive.txt'), 'OUTSIDE DIST');
  fs.symlinkSync(outside, path.join(dir, 'dist/nested/external'), 'junction');
  build(dir);
  assert.equal(fs.readFileSync(path.join(outside, 'must-survive.txt'), 'utf8'), 'OUTSIDE DIST');
  assert(!fs.existsSync(path.join(dir, 'dist/nested/stale-secret.txt')));
  assert(!fs.existsSync(path.join(dir, 'dist/private-note.txt')));
  assert.equal(fs.readFileSync(path.join(dir, 'private-note.txt'), 'utf8'), 'NEVER DELETE OR COPY');
});


test('asset hashes and even reviewed-parent references cannot introduce unseen public assets', async t => {
  const { build } = await import('../build.mjs');
  const dir = fixture(t);
  pinFixture(dir);
  const original = fs.readFileSync(path.join(dir, 'asset/og-image.jpg'));
  fs.writeFileSync(path.join(dir, 'asset/og-image.jpg'), 'CHANGED ASSET');
  assert.throws(() => build(dir), /reviewed manifest allowlist/);
  fs.writeFileSync(path.join(dir, 'asset/og-image.jpg'), original);
  // Review the parent HTML bytes, but deliberately do not approve the new asset.
  fs.writeFileSync(path.join(dir, 'index.html'), '<img src="asset/unseen.png">');
  pinFixture(dir);
  fs.writeFileSync(path.join(dir, 'asset/unseen.png'), 'PUBLIC BUT NOT REVIEWED');
  assert.throws(() => build(dir), /reviewed manifest allowlist/);
  assert(!fs.existsSync(path.join(dir, 'dist')));
});
