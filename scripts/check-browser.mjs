// Runs tests/browser-qa.html in a headless browser against an assembled site and prints the outcome.
//   npm run check:browser
// Uses an installed Chrome, Chromium, Edge or Firefox; set BROWSER=/path/to/browser to choose one.
// The browser gets a fresh profile, which is removed afterwards. The page sends its result back to
// the local server this script starts, so no browser driver is needed.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const limit = 5 * 60 * 1000;
const mac = name => `/Applications/${name}.app/Contents/MacOS/${name}`;
const candidates = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'firefox', mac('Google Chrome'), mac('Chromium'), mac('Microsoft Edge'), '/Applications/Firefox.app/Contents/MacOS/firefox'];
const found = command => command.includes(sep) ? existsSync(command) : spawnSync('which', [command]).status === 0;
const browser = process.env.BROWSER || candidates.find(found);
if (!browser || !found(browser)) { console.error(browser ? `No browser at ${browser}.` : 'No Chrome, Chromium, Edge or Firefox found. Set BROWSER=/path/to/browser.'); process.exit(2); }

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const work = mkdtempSync(join(tmpdir(), 'sf-browser-')), site = join(work, 'site'), profile = join(work, 'profile');
let child, server, timer, output = '', finished = false;
async function finish(code, message) {
  if (finished) return;
  finished = true; clearTimeout(timer); process.exitCode = code;
  (code ? console.error : console.log)(message);
  if (child && child.exitCode === null && child.signalCode === null) {
    const gone = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    const force = setTimeout(() => child.kill('SIGKILL'), 5000);
    await gone; clearTimeout(force);
  }
  server?.closeAllConnections?.(); server?.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => finish(130, 'Stopped.'));

execFileSync(join(root, 'scripts/build-site.sh'), [site]);
// The app is served from a subfolder, as on GitHub Pages. The test page and its test methods come from the repository.
const base = '/stat-fighter/';
server = createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  if (request.method === 'POST' && path === `${base}qa-result`) {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      response.end();
      let result;
      try { result = JSON.parse(body); } catch { return finish(1, 'The test page sent an unreadable result.'); }
      if (result.ok && result.count > 0) finish(0, `Browser: ${result.count} checks passed (${result.agent}).`);
      else finish(1, `Browser: failed after ${result.count} checks: ${result.error}\n  last passed: ${result.last}`);
    });
    return;
  }
  const local = path.startsWith(base) ? normalize(path.slice(base.length) || 'index.html') : '..';
  const file = local === join('tests', 'browser-qa.html') || local.startsWith(join('tests', 'fixtures', sep)) ? join(root, local) : join(site, local);
  if (request.method !== 'GET' || local.startsWith('..') || !existsSync(file) || !statSync(file).isFile()) { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(response);
});
server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}${base}tests/browser-qa.html?auto`;
  const firefox = /firefox/i.test(browser);
  if (firefox) {
    execFileSync('mkdir', ['-p', profile]);
    // No first-run pages, no update or telemetry traffic, and timers at full speed.
    writeFileSync(join(profile, 'user.js'), Object.entries({ 'browser.shell.checkDefaultBrowser': false, 'browser.aboutwelcome.enabled': false, 'datareporting.policy.dataSubmissionEnabled': false, 'toolkit.telemetry.enabled': false, 'app.update.enabled': false, 'app.normandy.enabled': false, 'browser.startup.homepage_override.mstone': 'ignore', 'dom.min_background_timeout_value': 4, 'network.captive-portal-service.enabled': false, 'network.connectivity-service.enabled': false })
      .map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`).join('\n'));
  }
  const args = firefox ? ['--headless', '--no-remote', '--profile', profile, '--window-size=1400,1000', url]
    : ['--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--window-size=1400,1000', url];
  child = spawn(browser, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-2000); });
  child.on('error', error => finish(1, `Could not start ${browser}: ${error.message}`));
  child.on('exit', code => finish(1, `The browser closed before the checks finished (exit ${code}).\n${output}`));
  timer = setTimeout(() => finish(1, `No result after ${limit / 60000} minutes.\n${output}`), limit);
});
