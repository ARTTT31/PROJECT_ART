#!/usr/bin/env node
/**
 * Thai copy outside `tr()` can only shrink.
 *
 * Finishing the `th`/`en` migration is a per-screen job, so this does not demand
 * zero Thai. It records how much each file currently carries in
 * `scripts/i18n-baseline.json` and fails when a file grows past its record, or
 * when a new file arrives carrying Thai at all. A screen that is migrated can
 * lower its number (rerun with `--write`), so the baseline only ever ratchets
 * down.
 *
 *     node scripts/check-i18n-ratchet.mjs           # gate
 *     node scripts/check-i18n-ratchet.mjs --write   # record the current state
 *
 * Counts are Thai code points per file, ignoring tests and the message
 * catalogue itself. A `tr('ไทย', 'English')` pair still counts — this measures
 * how much untranslated copy a file holds, not how many characters are typed.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SRC = join(ROOT, 'src');
const BASELINE = join(ROOT, 'scripts', 'i18n-baseline.json');
const THAI = /[\u0E00-\u0E7F]/gu;
const SKIP = [/\.test\.[jt]sx?$/, /i18n[\\/]messages\.ts$/, /\.d\.ts$/];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.[jt]sx?$/.test(entry)) out.push(full);
  }
  return out;
}

const counts = {};
for (const file of walk(SRC)) {
  const rel = relative(ROOT, file).split(sep).join('/');
  if (SKIP.some((pattern) => pattern.test(rel))) continue;
  const text = readFileSync(file, 'utf8');
  const found = text.match(THAI);
  if (found) counts[rel] = found.length;
}

const write = process.argv.includes('--write');
const previous = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};
const next = { ...previous, ...counts };
// Drop files that no longer hold Thai, so the baseline tracks the code.
for (const key of Object.keys(next)) if (!(key in counts)) delete next[key];

if (write) {
  writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`[i18n] recorded ${Object.keys(next).length} files`);
  process.exit(0);
}

const problems = [];
for (const [file, count] of Object.entries(counts)) {
  const allowed = previous[file] ?? 0;
  if (count > allowed) {
    problems.push(`  ${file}: ${count} Thai code points, baseline ${allowed}`);
  }
}

if (problems.length > 0) {
  console.error(
    '[i18n] untranslated Thai was added. Wrap the new copy in tr("ไทย", "English")\n' +
      'or, when it is a translation of existing copy, remove the Thai literal:\n',
  );
  console.error(problems.join('\n'));
  process.exit(1);
}

console.log(`[i18n] no file grew past its baseline (${Object.keys(counts).length} files checked)`);
