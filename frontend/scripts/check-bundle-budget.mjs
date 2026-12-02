#!/usr/bin/env node
/**
 * Keep the shipped JavaScript from creeping up unnoticed.
 *
 * `npm run build` proves the app compiles, not that it stayed small: every new
 * widget or dialog adds chunks and nobody reads the size table Next prints.
 *
 * This walks the built `static/chunks` directory rather than reading a manifest:
 * the manifest's per-route shape changes between Next releases (App Router here
 * writes no `app-build-manifest.json` at all), while the chunk files are what
 * the browser actually downloads. Two numbers are pinned:
 *
 *   totalKb        every JS chunk the build emits
 *   largestChunkKb the biggest single chunk (a vendor chunk that doubles)
 *
 *     npm run build && node scripts/check-bundle-budget.mjs
 *     node scripts/check-bundle-budget.mjs --write   # record today's sizes
 *
 * A shrinking build is fine; rerun with `--write` to tighten the numbers. Growth
 * must be a deliberate change that raises them in the same commit.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const CHUNKS = join(ROOT, '.next', 'static', 'chunks');
const BUDGET = join(ROOT, 'bundle-budget.json');
// A change under this is noise (a renamed symbol, a reshuffled chunk).
const TOLERANCE_KB = 40;

if (!existsSync(CHUNKS)) {
  console.error('[bundle] .next/static/chunks is missing — run `npm run build` first');
  process.exit(1);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (entry.endsWith('.js')) out.push(full);
  }
  return out;
}

const files = walk(CHUNKS);
if (files.length === 0) {
  console.error('[bundle] the build emitted no JS chunks');
  process.exit(1);
}

let total = 0;
let largest = { name: '', kb: 0 };
for (const file of files) {
  const kb = statSync(file).size / 1024;
  total += kb;
  if (kb > largest.kb) largest = { name: file.slice(CHUNKS.length + 1), kb };
}

const measured = {
  totalKb: Math.round(total),
  largestChunkKb: Math.round(largest.kb),
};

const write = process.argv.includes('--write');
if (write) {
  writeFileSync(BUDGET, `${JSON.stringify(measured, null, 2)}\n`);
  console.log(
    `[bundle] recorded total ${measured.totalKb} KB, largest chunk ${measured.largestChunkKb} KB`,
  );
  process.exit(0);
}

const budget = existsSync(BUDGET) ? JSON.parse(readFileSync(BUDGET, 'utf8')) : {};
const offenders = [];
for (const key of ['totalKb', 'largestChunkKb']) {
  const allowed = budget[key];
  if (allowed === undefined) {
    offenders.push(`${key}: ${measured[key]} KB (no budget recorded)`);
  } else if (measured[key] > allowed + TOLERANCE_KB) {
    offenders.push(`${key}: ${measured[key]} KB, budget ${allowed} KB`);
  }
}

if (offenders.length > 0) {
  console.error(
    '[bundle] the build grew past its budget.\n' +
      `Largest chunk: ${largest.name} (${Math.round(largest.kb)} KB).\n` +
      'Split the route (dynamic import) or raise bundle-budget.json on purpose:\n',
  );
  console.error(offenders.join('\n'));
  process.exit(1);
}

console.log(
  `[bundle] total ${measured.totalKb} KB across ${files.length} chunks, ` +
    `largest ${measured.largestChunkKb} KB — within budget`,
);
