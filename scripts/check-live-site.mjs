#!/usr/bin/env node
/**
 * Live site check: compares every file of src/public (as committed) with what GitHub Pages serves.
 *
 * Why: on 2026-12-13 Pages started serving five files as empty (0 bytes) a few minutes after a
 * successful deploy. food-log.js was one of them, so the whole app stopped loading. Nothing in
 * the repo had changed, and a plain redeploy fixed it.
 *
 * Exit code 0 = the live site matches, 1 = some files are missing, empty or a different size.
 * Used by .github/workflows/site-health.yml, which redeploys when this fails.
 *
 *   node scripts/check-live-site.mjs [--retries N] [--wait SECONDS]
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = (process.env.SITE_URL || 'https://guylerxd.github.io/my-recipes/').replace(/\/?$/, '/');
// Written by the deploy itself (daily Listi snapshot), so it never matches the repo.
const SKIP = new Set(['pantry.json']);

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? Number(args[i + 1]) : fallback;
};
const RETRIES = argValue('--retries', 1);
const WAIT_SECONDS = argValue('--wait', 60);

const here = path.dirname(fileURLToPath(import.meta.url));

// Sizes as git stores them (what the deploy uploads), so a Windows checkout with CRLF
// line endings still compares correctly. Untracked files are left out on purpose.
const PREFIX = 'src/public/';
const tree = execFileSync('git', ['ls-tree', '-r', '-l', '-z', 'HEAD', PREFIX], { cwd: path.join(here, '..'), encoding: 'utf8' });
const expected = tree.split('\0').filter(Boolean).map(line => {
  const [meta, file] = line.split('\t'); // "<mode> blob <sha> <size>\t<path>"
  return { rel: file.slice(PREFIX.length), size: Number(meta.trim().split(/\s+/).pop()) };
}).filter(f => !SKIP.has(f.rel));
if (!expected.length) {
  console.log('::error::No files found under src/public in git.');
  process.exit(1);
}

async function liveSize(rel) {
  // A fresh query string skips the CDN copy of the exact URL the app uses.
  const url = `${SITE}${rel.split('/').map(encodeURIComponent).join('/')}?health=${Date.now()}`;
  const res = await fetch(url, { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) return `HTTP ${res.status}`;
  return (await res.arrayBuffer()).byteLength; // fetch already undoes gzip
}

async function findProblems() {
  const problems = [];
  for (const { rel, size } of expected) {
    let live;
    try {
      live = await liveSize(rel);
    } catch (err) {
      live = err.cause?.code || err.message;
    }
    if (live !== size) problems.push({ rel, expected: size, live });
  }
  return problems;
}

let problems = [];
for (let attempt = 1; attempt <= RETRIES; attempt++) {
  problems = await findProblems();
  if (!problems.length) break;
  console.warn(`Attempt ${attempt}/${RETRIES}: ${problems.length} file(s) differ.`);
  if (attempt < RETRIES) await new Promise(r => setTimeout(r, WAIT_SECONDS * 1000));
}

if (problems.length) {
  for (const p of problems) console.log(`::error::${p.rel}: live=${p.live}, expected ${p.expected} bytes`);
  process.exit(1);
}
console.log(`Live site OK: ${expected.length} files match ${SITE}`);
