// Checks an assembled site: every file the app refers to is there and available offline, and nothing
// else was published.
//   node scripts/check-site.mjs <site-dir>     (npm run check builds a fresh site and runs this)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export function checkSite(dir) {
  const problems = [], read = file => readFileSync(join(dir, file), 'utf8');
  const listing = folder => readdirSync(join(dir, folder)).flatMap(name => { const path = posix.join(folder, name); return statSync(join(dir, path)).isDirectory() ? listing(path) : [path]; });
  const published = listing('.');
  const needed = new Map();   // file → where it is referred to
  const need = (path, from, base = '.') => {
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(path)) return;   // other sites, data: and page anchors
    const file = posix.normalize(posix.join(base, path.split(/[?#]/)[0]));
    if (!needed.has(file)) needed.set(file, from);
  };

  const page = read('index.html');
  for (const [, path] of page.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) need(path, 'index.html');
  for (const file of published.filter(f => f.endsWith('.css'))) for (const [, path] of read(file).matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) need(path, file, posix.dirname(file));
  for (const icon of JSON.parse(read('manifest.webmanifest')).icons) need(icon.src, 'manifest.webmanifest');
  const context = { StatFighter: {} }; context.globalThis = context;
  vm.runInNewContext(read('journey/content.js'), context);
  const { fighters, cpu, worldMap } = context.StatFighter.content;
  need(worldMap.image, 'world map'); if (cpu.image) need(cpu.image, 'The Null');
  for (const f of Object.values(fighters)) if (!f.artPending) {
    need(f.image, f.name); need(f.stageImage, f.name);
    need(f.image.replace('/assets/web/', '/assets/thumb/'), `${f.name}'s thumbnail`);
  }
  need('index.html', 'the site');

  // The list inside the service worker, read by running it without its event handlers.
  const worker = { self: { registration: { scope: 'https://site.test/' }, addEventListener() {} }, URL };
  const precached = [...vm.runInNewContext(`${read('sw.js')}\n;files`, worker)].map(f => posix.normalize(f));
  for (const file of precached.filter((f, i) => precached.indexOf(f) !== i)) problems.push(`sw.js lists ${file} twice`);
  // The worker answers assets/web/<file> with the full-size assets/<file>.
  const offline = file => file.replace(/^assets\/web\//, 'assets/');
  for (const [file, from] of needed) {
    if (!existsSync(join(dir, file))) problems.push(`${file} is missing from the site (used by ${from})`);
    if (!precached.includes(offline(file))) problems.push(`${offline(file)} is not in the offline list in sw.js (used by ${from})`);
  }
  for (const file of precached) if (!existsSync(join(dir, file))) problems.push(`sw.js lists ${file}, which is not in the site`);
  const used = new Set([...needed.keys()].map(offline));
  // Installed separately by the browser or kept for reference, not referred to by a page.
  const standalone = new Set(['manifest.webmanifest']);
  for (const file of precached) if (!used.has(file) && !standalone.has(file)) problems.push(`sw.js lists ${file}, which nothing uses`);
  for (const file of published) {
    if (file.endsWith('.js') && file !== 'sw.js' && !needed.has(file)) problems.push(`${file} is published but index.html does not load it`);
    if (!/\.(?:html|css|js|webmanifest|webp|png|ttf)$/.test(file) && !['.nojekyll', 'assets/fonts/OFL.txt'].includes(file)) problems.push(`${file} should not be published`);
  }
  return { problems, published: published.length, needed: needed.size, precached: precached.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) { console.error('usage: node scripts/check-site.mjs <site-dir>'); process.exit(2); }
  const { problems, published, needed, precached } = checkSite(process.argv[2]);
  if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
  else console.log(`Site: ${published} files published, ${needed} used by the app, ${precached} available offline.`);
}
