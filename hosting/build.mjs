// Hosting-only, dependency-free byte-preserving public asset packager.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const PAGES = Object.freeze(['index.html', 'home-shop.html', 'recipes.html', 'how-it-works.html', 'our-story.html', 'contact.html', 'mi-goreng-mamak.html', 'nasi-goreng-kampung.html', 'privacy.html']);
export const HEADERS = 'https://:worker.:account.workers.dev/*\n  X-Robots-Tag: noindex, nofollow\n\nhttps://:project.pages.dev/*\n  X-Robots-Tag: noindex, nofollow\n\nhttps://:branch.:project.pages.dev/*\n  X-Robots-Tag: noindex, nofollow\n';
export const PUBLIC_METADATA_ASSETS = Object.freeze(['asset/og-image.jpg']);
export const REDIRECTS = '/ /index.html 200\n';
const assetExtension = /\.(?:css|js|png|jpe?g|webp|gif|svg|ico|avif|woff2?|ttf|otf|eot|pdf|mp4|webm|mp3|ogg)$/i;
const forbidden = /(?:^|\/)(?:\.[^/]*|README[^/]*|tests?|outputs?|infra|internal|docs?|templates?|screenshots?)(?:\/|$)|(?:screenshot|template)|\.map$/i;
const entities = value => value.replace(/&amp;/g, '&').replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n) => String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n)));

function references(text, ext) {
  const refs = [];
  // Follow HTML attributes, including standard unquoted URL attributes.
  if (ext === '.html') {
    for (const m of text.matchAll(/\b(?:src|href|poster|data-src|data-srcset|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"'=<>`]+))/gi)) {
      const value = m[1] ?? m[2] ?? m[3];
      if (/srcset\s*=/i.test(m[0])) {
        for (const candidate of value.split(',')) refs.push(candidate.trim().replace(/\s+\d+(?:\.\d+)?[wx]\s*$/, ''));
      } else refs.push(value);
    }
  }
  if (ext === '.html' || ext === '.css') {
    for (const m of text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi)) refs.push(m[1] ?? m[2] ?? m[3]);
    for (const m of text.matchAll(/@import\s+["']([^"']+)["']/gi)) refs.push(m[1]);
  }
  // Local asset strings in inline/external JS (never execute site JS).
  if (ext === '.html' || ext === '.js') {
    const scriptText = ext === '.html' ? [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n') : text;
    for (const m of scriptText.matchAll(/["'`]((?:\/?asset\/|\.\.?\/)[^"'`\n]+)["'`]/g)) refs.push(m[1]);
  }
  return [...new Set(refs.map(entities))];
}

function localReference(raw, from) {
  raw = raw.trim();
  if (!raw || /^(?:#|\/\/|[a-z][a-z\d+.-]*:)/i.test(raw)) return null;
  const clean = decodeURIComponent(raw.split(/[?#]/)[0]);
  if (!clean) return null;
  if (clean.includes('\\') || /[\x00-\x1f:]/.test(clean)) throw new Error(`Unsafe reference: ${raw}`);
  const parts = clean.replace(/^\//, '').split('/');
  if (parts.includes('..')) throw new Error(`Path traversal reference: ${raw}`);
  const relative = clean.startsWith('/') ? clean.slice(1) : path.posix.join(path.posix.dirname(from), clean);
  return relative === '' || relative === '.' ? 'index.html' : relative;
}

function safeFile(root, relative) {
  let current = root;
  for (const component of relative.split('/')) {
    current = path.join(current, component);
    const entry = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!entry) return null;
    if (entry.isSymbolicLink()) throw new Error(`Symlink prohibited: ${relative}`);
  }
  const stat = fs.statSync(current);
  if (!stat.isFile()) throw new Error(`Not a regular file: ${relative}`);
  return current;
}

export function inspect(sourceRoot) {
  const root = path.resolve(sourceRoot);
  if (fs.lstatSync(root).isSymbolicLink()) throw new Error('Symlink source root prohibited');
  const queue = [...PAGES, ...PUBLIC_METADATA_ASSETS], visited = new Set(), files = [], missing = [], excluded = [], external = [];
  while (queue.length) {
    const relative = queue.shift();
    if (visited.has(relative)) continue;
    visited.add(relative);
    const source = safeFile(root, relative);
    if (!source) {
      if (PAGES.includes(relative)) throw new Error(`Required page missing: ${relative}`);
      if (PUBLIC_METADATA_ASSETS.includes(relative)) throw new Error(`Required metadata asset missing: ${relative}`);
      continue;
    }
    const bytes = fs.readFileSync(source);
    if (bytes.length > 25 * 1024 * 1024) throw new Error(`Asset exceeds 25 MiB: ${relative}`);
    files.push({ path: relative, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    const ext = path.posix.extname(relative).toLowerCase();
    if (!['.html', '.css', '.js', '.svg'].includes(ext)) continue;
    for (const reference of references(bytes.toString('utf8'), ext === '.svg' ? '.html' : ext)) {
      const target = localReference(reference, relative);
      if (target === null) { if (/^(?:https?:|\/\/)/i.test(reference)) external.push({ from: relative, reference }); continue; }
      if (forbidden.test(target) || !(PAGES.includes(target) || (target.startsWith('asset/') && assetExtension.test(target)))) {
        excluded.push({ from: relative, reference, target }); continue;
      }
      if (!safeFile(root, target)) { missing.push({ from: relative, reference, target }); continue; }
      queue.push(target);
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  if (files.length + 2 > 20000) throw new Error('Asset count exceeds Cloudflare Free 20,000-file limit');
  return { sourceFiles: files.length, outputFiles: files.length + 2, totalBytes: files.reduce((sum, f) => sum + f.bytes, 0) + Buffer.byteLength(HEADERS + REDIRECTS), maxAssetBytes: Math.max(...files.map(f => f.bytes)), files, missing, excluded, external };
}

function assertReviewed(root, report) {
  if (report.missing.length || report.excluded.length) throw new Error('Missing/excluded public references: ' + JSON.stringify({ missing: report.missing, excluded: report.excluded }));
  const manifestPath = safeFile(root, 'hosting/public-manifest.json');
  if (!manifestPath) throw new Error('Reviewed public manifest is required');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.files) || !Array.isArray(manifest.gitLfFiles)) throw new Error('Invalid reviewed manifest');
  const reviewed = new Map();
  const validEntry = entry => entry && typeof entry.path === 'string' &&
    !entry.path.includes('\\') && !entry.path.split('/').some(p => !p || p === '.' || p === '..') &&
    !forbidden.test(entry.path) && (PAGES.includes(entry.path) || (entry.path.startsWith('asset/') && assetExtension.test(entry.path))) &&
    Number.isSafeInteger(entry.bytes) && entry.bytes >= 0 && entry.bytes <= 25 * 1024 * 1024 && /^[0-9a-f]{64}$/.test(entry.sha256);
  for (const entry of manifest.files) {
    if (!validEntry(entry) || reviewed.has(entry.path)) throw new Error('Invalid/duplicate reviewed manifest entry');
    reviewed.set(entry.path, [entry]);
  }
  const variantPaths = new Set();
  for (const variant of manifest.gitLfFiles) {
    if (!validEntry(variant) || !reviewed.has(variant.path) || variantPaths.has(variant.path)) throw new Error('Invalid reviewed LF manifest variant');
    variantPaths.add(variant.path);
    reviewed.get(variant.path).push(variant);
  }
  if (reviewed.size !== report.files.length || report.files.some(f => !reviewed.get(f.path)?.some(v => v.bytes === f.bytes && v.sha256 === f.sha256))) {
    throw new Error('Public closure differs from reviewed manifest allowlist/hashes; independent review required');
  }
}

export function build(sourceRoot) {
  const root = path.resolve(sourceRoot);
  const report = inspect(root);
  assertReviewed(root, report);
  // Snapshot and re-hash all approved bytes before deleting output, so a source
  // mutation between tracing and copying cannot publish unreviewed contents.
  const snapshots = new Map(report.files.map(f => {
    const bytes = fs.readFileSync(safeFile(root, f.path));
    if (bytes.length !== f.bytes || createHash('sha256').update(bytes).digest('hex') !== f.sha256) throw new Error(`Source changed during build: ${f.path}`);
    return [f.path, bytes];
  }));
  const output = path.join(root, 'dist');
  const outputEntry = fs.lstatSync(output, { throwIfNoEntry: false });
  if (outputEntry?.isSymbolicLink()) throw new Error('Symlink output prohibited');
  // Only this fixed direct child is removed. No caller-supplied output path.
  fs.rmSync(output, { recursive: true, force: true });
  fs.mkdirSync(output);
  for (const [relative, bytes] of snapshots) {
    const destination = path.join(output, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, bytes);
  }
  fs.writeFileSync(path.join(output, '_headers'), HEADERS);
  fs.writeFileSync(path.join(output, '_redirects'), REDIRECTS);
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const report = build(root);
  console.log(JSON.stringify(report, null, 2));
}
