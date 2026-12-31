/**
 * Opens Loud1d in a real browser and reports what is on screen.
 *
 * jsdom proved the app runs. It cannot prove anyone can read it: no layout, no paint, no
 * type sizes. This opens a real Chromium at desktop and phone sizes, captures uncaught
 * errors, and writes screenshots to look at.
 *
 * Usage: node test/browser-check.mjs [baseUrl]
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4173';
const shots = join(import.meta.dirname, '..', 'screenshots');
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const results = [];

async function look(name, path, viewport) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 500 });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  let loadError = null;
  try {
    await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 45_000 });
  } catch (e) { loadError = e.message.split('\n')[0]; }
  await page.waitForTimeout(3000);

  const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  const file = join(shots, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true }).catch(() => {});
  results.push({ name, path, text, consoleErrors, pageErrors, loadError, file });
  await context.close();
}

await look('desktop', '/', { width: 1280, height: 900 });
await look('phone', '/', { width: 390, height: 844 });
await browser.close();

console.log(`\nLoud1d in a real browser — ${BASE}\n`);
let bad = 0;
for (const r of results) {
  console.log(`  ${r.name}`);
  if (r.loadError) { console.log(`    FAIL  did not load: ${r.loadError}`); bad++; }
  if (r.pageErrors.length) {
    bad++;
    console.log('    FAIL  uncaught errors:');
    for (const e of [...new Set(r.pageErrors)].slice(0, 4)) console.log(`            ${e.split('\n')[0].slice(0, 140)}`);
  }
  if (r.consoleErrors.length) {
    console.log('    note  console errors:');
    for (const e of [...new Set(r.consoleErrors)].slice(0, 3)) console.log(`            ${e.slice(0, 140)}`);
  }
  if (!r.text) { console.log('    FAIL  no text rendered'); bad++; }
  else console.log(`    ok    ${r.text.length} characters rendered`);
  console.log(`    shot: ${r.file}\n`);
}
console.log(bad ? `  ${bad} problem(s).\n` : '  Both sizes rendered with no uncaught errors.\n');
process.exit(bad ? 1 : 0);
