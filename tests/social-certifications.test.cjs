const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const { restoreYezza } = require('./yezza-slot.cjs');
const base = '68deef523de851962363c4e5a8ad91e743575a0d';
const read = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const original = p => execFileSync('git', ['show', `${base}:${p}`], { cwd: root, encoding: 'utf8', maxBuffer: 2e6 }).replace(/\r\n/g, '\n');
const pages = JSON.parse(original('hosting/public-manifest.json')).files.map(x => x.path).filter(p => p.endsWith('.html'));
const common = ['index.html', 'home-shop.html', 'contact.html', 'how-it-works.html', 'our-story.html', 'recipes.html'];
const official = ['https://shopee.com.my/mdeelicious', 'https://www.facebook.com/mdeeliciousofficial', 'https://www.instagram.com/mdeelicious/', 'https://www.youtube.com/@mdeeliciousofficial'];
const newBrands = ['shopee', 'facebook', 'instagram', 'youtube'];
const anchors = s => [...s.matchAll(/<a\b[\s\S]*?<\/a\s*>/g)].map(m => m[0]);
const href = s => s.match(/\bhref="([^"]+)"/)[1];
const oldSlot = s => s.match(/<div class="nav-button-wrap"[^>]*>([\s\S]*?)(?=\s*<div\s+class="w-commerce-commercecartwrapper")/)[1];
const newSlot = s => s.match(/<!-- mdee-header-actions:start -->([\s\S]*?)<!-- mdee-header-actions:end -->/)?.[1];
for (const p of common) test(`${p}: six ordered accessible icons then unchanged Shop CTA`, () => {
  const s = read(p), slot = newSlot(s);
  assert.ok(slot, 'new header action group missing');
  const actual = anchors(slot), old = anchors(oldSlot(original(p)));
  assert.equal(actual.length, 7);
  assert.deepEqual(actual.map(href), [href(old[0]), href(old[2]), ...official, href(old[1])]);
  assert.equal(actual[0], old[0], 'original WA markup/SVG/href/aria retained');
  assert.equal(actual[1], old[2], 'original TikTok markup/SVG/href retained');
  assert.equal(actual[6], old[1], 'original Shop CTA retained');
  actual.slice(0, 6).forEach(a => assert.match(a, /aria-label="[^"]+"/));
  newBrands.forEach((brand, i) => assert.match(actual[i + 2], new RegExp(`src="/asset/social/${brand}\\.svg"`)));
});
for (const p of pages) test(`${p}: original Halal then MeSTI badges and exact draft number inside footer brand`, () => {
  const s = read(p), brand = s.match(/<div class="mdee-site-footer-brand">([\s\S]*?)(?=<nav class="mdee-site-footer-menu")/)[1];
  const block = brand.match(/<!-- mdee-certifications:start -->([\s\S]*?)<!-- mdee-certifications:end -->/)?.[1];
  assert.ok(block, 'certification badge block missing');
  const images = [...block.matchAll(/<img[^>]+src="([^"]+)"[^>]*>/g)];
  assert.deepEqual(images.map(m => m[1]), ['/asset/certifications/Logo_Halal_Malaysia_Web.svg', '/asset/certifications/Logo_MeSTI_Web.svg']);
  assert.equal((block.match(/MS1500 1 089-10\/2021/g) || []).length, 1);
  assert.ok(block.indexOf('MS1500 1 089-10/2021') < block.indexOf('Logo_MeSTI_Web.svg'));
  assert.ok(brand.indexOf('promotions.</p>') < brand.indexOf('mdee-certifications:start'));
  assert.match(s, /<link rel="stylesheet" href="\/asset\/site-social-certifications.css">/);
});
for (const p of pages) test(`${p}: entire baseline unchanged outside exact approved insertions/action slot`, () => {
  let s = read(p), before = original(p);
  if (p === 'home-shop.html') s = restoreYezza(s);
  if (p === 'our-story.html') {
    // Subsequent exact owner copy; separate invariant locks every other slot.
    s = s.replace(/<!-- story-legacy-copy-style:start -->[\s\S]*?<!-- story-legacy-copy-style:end -->\n/, '');
    const content = /<div class="about-content">[\s\S]*?<\/div>(?=<div class="about-image-wrap">)/;
    s = s.replace(content, before.match(content)[0]);
    // Later owner-approved media-only draft; its complete invariant is tested separately.
    s = s.replace(/<!-- story-culinary-style:start -->[\s\S]*?<!-- story-culinary-style:end -->\n/, '');
    s = s.replace(/<p class="story-culinary-ai-note">[^<]*<\/p>/, '');
    const image = /<img\b[^>]*class="about-image-2"[^>]*>/;
    s = s.replace(image, before.match(image)[0]);
  }
  s = s.replace(/<link rel="stylesheet" href="\/asset\/site-social-certifications.css">\n/, '');
  s = s.replace(/<!-- mdee-certifications:start -->[\s\S]*?<!-- mdee-certifications:end -->/, '');
  if (common.includes(p)) {
    const match = s.match(/<div class="nav-button-wrap"[^>]*>([\s\S]*?)(?=\s*<div\s+class="w-commerce-commercecartwrapper")/);
    s = s.replace(match[0], match[0].replace(match[1], oldSlot(before)));
  }
  assert.equal(s, before, 'includes unchanged Webflow cart/hamburger, counter/GA markup and all page content');
});
test('shared scoped CSS: 44px targets, 22px glyphs, responsive wrap and original-ratio badge images', () => {
  assert.ok(fs.existsSync(path.join(root, 'asset/site-social-certifications.css')), 'shared stylesheet missing');
  const s = read('asset/site-social-certifications.css');
  for (const expected of ['44px', '22px', '.mdee-header-actions', '.mdee-certifications', 'height: auto', '@media', 'flex-wrap: wrap', ':focus-visible']) assert.ok(s.includes(expected), expected);
  assert.doesNotMatch(s, /filter:|object-fit:\s*(cover|fill)/);
});
test('protected Counter/GA/hosting/database files unchanged against fixed base (EOL normalized)', () => {
  const tracked = execFileSync('git', ['ls-tree', '-r', '--name-only', base], { cwd: root, encoding: 'utf8' }).trim().split('\n');
  const protectedFiles = tracked.filter(p => /^(asset\/mdee-(analytics|visit-counter)|hosting\/|counter\/|db\/|migrations\/|wrangler|vercel\.json)/.test(p) && p !== 'hosting/public-manifest.json');
  for (const p of protectedFiles) {
    const expected = p === 'hosting/tests/build.test.mjs'
      ? original(p).replace('baseline.gitLfFiles.length, 16,', 'baseline.gitLfFiles.length, 17,').replace('report.sourceFiles, 102)', 'report.sourceFiles, 110)').replace('report.outputFiles, 104)', 'report.outputFiles, 112)')
      : original(p);
    assert.equal(read(p), expected, p);
  }
});
