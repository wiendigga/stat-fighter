// The one command to run before merging. Locally and on pull requests it does the same thing.
//   npm run check                tests, golden record, and a fresh build of the site
//   npm run check -- --browser   the same, then the browser checks
// Run `npm run check:r` as well after changing calculations or R code (needs R).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const work = mkdtempSync(join(tmpdir(), 'sf-check-')), site = join(work, 'site');
const tests = ['tests', join('tests', 'methods')].flatMap(dir => readdirSync(dir).filter(file => file.endsWith('.test.mjs')).map(file => join(dir, file)));
const steps = [
  ['Tests and golden record', process.execPath, ['--test', ...tests]],
  ['Build the site', 'scripts/build-site.sh', [site, 'check']],
  ['Check the site', process.execPath, ['scripts/check-site.mjs', site]],
  ...(process.argv.includes('--browser') ? [['Browser checks', process.execPath, ['scripts/check-browser.mjs']]] : []),
];
let failed = null;
for (const [name, command, args] of steps) {
  const start = Date.now(), run = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const seconds = ((Date.now() - start) / 1000).toFixed(1), output = `${run.stdout ?? ''}${run.stderr ?? ''}${run.error ? `${run.error.message}\n` : ''}`;
  if (run.status !== 0) {
    // The test runner repeats every failure in full after this heading.
    const summary = output.search(/^✖ failing tests:|^# failing tests|^not ok /m);
    console.log(`FAIL  ${name} (${seconds} s)\n\n${(summary >= 0 ? output.slice(summary) : output).trim()}\n`);
    failed = name; break;
  }
  const detail = output.match(/^(?:ℹ|#) pass \d+/m)?.[0].replace(/^\S+ pass (\d+)/, '$1 passed') ?? output.trim().split('\n').at(-1);
  console.log(`ok    ${name} (${seconds} s)${detail ? ` — ${detail}` : ''}`);
}
rmSync(work, { recursive: true, force: true });
console.log(failed ? `Stopped at: ${failed}.` : 'All checks passed.');
process.exitCode = failed ? 1 : 0;
