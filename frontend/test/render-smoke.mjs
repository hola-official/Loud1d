/**
 * Does the built app actually mount and render, against the real server?
 *
 * Not a substitute for opening it in a browser: jsdom has no layout, no paint and no real
 * event loop, so this cannot tell you whether anything LOOKS right. What it does catch is
 * the failure that matters most and is invisible to a typecheck — the app throwing on
 * first render, leaving a blank page.
 *
 * Usage: node test/render-smoke.mjs [preview-url]
 */
import { JSDOM } from 'jsdom';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PREVIEW = process.argv[2] ?? 'http://localhost:4173';
const dist = join(import.meta.dirname, '..', 'dist');

const assets = readdirSync(join(dist, 'assets'));
const jsFile = assets.find((f) => f.endsWith('.js'));
if (!jsFile) throw new Error('no built bundle in dist/assets — run pnpm build first');

const html = readFileSync(join(dist, 'index.html'), 'utf8');
const bundle = readFileSync(join(dist, 'assets', jsFile), 'utf8');

const errors = [];
const dom = new JSDOM(html, {
  url: PREVIEW,
  runScripts: 'outside-only',
  pretendToBeVisual: true,
});

dom.virtualConsole.on('jsdomError', (e) => errors.push(e.message));
dom.window.addEventListener('error', (e) => errors.push(String(e.error ?? e.message)));

// The app calls fetch on mount. Point it at the real preview server so this exercises the
// genuine path: browser -> preview proxy -> Loud1d server -> Parano1d node.
const requested = [];
dom.window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  requested.push(url);
  const full = url.startsWith('http') ? url : `${PREVIEW}${url}`;
  const r = await fetch(full, init);
  const body = await r.text();
  return {
    ok: r.ok, status: r.status,
    text: async () => body,
    json: async () => JSON.parse(body),
  };
};
dom.window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

try {
  dom.window.eval(bundle);
} catch (e) {
  errors.push(`bundle threw while evaluating: ${e.message}`);
}

// Give the mount effects and their fetches a moment to settle.
await new Promise((r) => setTimeout(r, 2500));

const root = dom.window.document.getElementById('root');
const text = root?.textContent ?? '';

// Which warning SHOULD be on screen depends on how the server is running, so ask it
// rather than assuming. Asserting the wrong one fails on a correctly-behaving app.
const health = await (await fetch(`${PREVIEW}/api/health`)).json().catch(() => null);
// The rule the working notes are strictest about: never show a sample as if it were real.
// Count what the server flags as an example, and require exactly that many labels on screen.
const listed = await (await fetch(`${PREVIEW}/api/requests`)).json().catch(() => ({ requests: [] }));
const exampleCount = (listed.requests ?? []).filter((r) => r.isExample).length;
const labelled = (text.match(/\[EXAMPLE\]/g) ?? []).length;

const walletWarning = health?.walletProof === 'insecure-development'
  ? { name: 'the wallet-checks-are-OFF warning is shown', test: /wallet checks turned OFF|act as anyone/i }
  : { name: 'the unproven-wallet gap is shown to the user', test: /cannot yet check|refused|not built yet/i };

const checks = [
  ['the app mounted something', root && root.children.length > 0],
  ['the masthead rendered', text.includes('Loud1d')],
  ['the promise is stated as holders getting coins back', text.includes('get their coins back')],
  ['it says locked NOID is a signal, not a payment', /signal, never a payment/i.test(text)],
  ['the wallet box never asks for a secret', /never asks for your seed phrase/i.test(text)],
  ['it called the server', requested.some((u) => u.includes('/health') || u.includes('/requests'))],
  [walletWarning.name, walletWarning.test.test(text)],
  ['the in-memory store warning is shown', /in memory|Do not fund/i.test(text)],
  [`every example request carries its label (${labelled} on screen, ${exampleCount} flagged by the server)`,
    labelled === exampleCount],
  ['requests are said to live off chain', /not on chain|only the pledges are on chain/i.test(text)],
  ['no React error boundary text', !/something went wrong/i.test(text)],
];

console.log(`\nRender smoke test against ${PREVIEW}\n`);
let failed = 0;
for (const [name, ok] of checks) {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}

if (errors.length) {
  console.log('\n  Errors raised while rendering:');
  for (const e of [...new Set(errors)]) console.log(`    - ${e}`);
}

console.log(`\n  ${checks.length - failed}/${checks.length} checks passed.`);
console.log('  jsdom has no layout or paint: this says the app RUNS, not that it LOOKS right.\n');

if (failed || errors.length) {
  console.log('  First 400 characters of what rendered:\n');
  console.log('  ' + text.slice(0, 400).replace(/\s+/g, ' '));
  process.exit(1);
}
