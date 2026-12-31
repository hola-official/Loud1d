/**
 * Does the server actually send the fields the UI says it reads?
 *
 * A typecheck cannot catch this: the frontend's types describe what it BELIEVES the server
 * sends, and nothing checks that belief against a running server. A renamed field would
 * typecheck on both sides and render as blank.
 *
 * So this reads the frontend's own type declarations out of api.ts, calls the real server
 * through the real proxy, and compares. Usage:
 *   node test/api-contract.mjs [preview-url] [owner-address]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const PREVIEW = process.argv[2] ?? 'http://localhost:4173';
const OWNER = process.argv[3] ?? process.env.LOUD1D_TEST_OWNER;
const API = `${PREVIEW}/api`;

const source = readFileSync(join(import.meta.dirname, '..', 'src', 'api.ts'), 'utf8');

/**
 * The field names a given exported type declares, at its top level.
 *
 * Brace-matched rather than regex-terminated: a type declared on one line, like
 * RequestList, otherwise runs past its own closing brace into the next declaration and
 * reports that one's fields as missing.
 */
function declaredFields(typeName) {
  const start = source.indexOf(`export type ${typeName} = {`);
  if (start === -1) throw new Error(`no type ${typeName} in api.ts`);

  const open = source.indexOf('{', start);
  let depth = 0;
  let end = -1;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end === -1) throw new Error(`unterminated type ${typeName}`);

  const body = source.slice(open + 1, end);
  const fields = new Set();
  let nest = 0;
  for (const piece of body.split(/[;\n]/)) {
    const key = /^\s*(\w+)\??\s*:/.exec(piece);
    if (nest === 0 && key) fields.add(key[1]);
    nest += (piece.match(/\{/g) ?? []).length - (piece.match(/\}/g) ?? []).length;
  }
  return fields;
}

async function get(path) {
  const r = await fetch(`${API}${path}`);
  return { status: r.status, body: await r.json() };
}
async function post(path, body) {
  const r = await fetch(`${API}${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}

const results = [];
function compare(label, typeName, payload) {
  const expected = declaredFields(typeName);
  const actual = new Set(Object.keys(payload ?? {}));
  const missing = [...expected].filter((f) => !actual.has(f));
  results.push({ label, typeName, missing, actual: [...actual] });
}

console.log(`\nAPI contract check against ${PREVIEW}\n`);

const health = await get('/health');
compare('GET /health', 'Health', health.body);

const list = await get('/requests?by=weight');
compare('GET /requests', 'RequestList', list.body);
if (list.body.requests?.length) {
  compare('GET /requests[0]', 'RankedRequest', list.body.requests[0]);
} else {
  results.push({ label: 'GET /requests[0]', typeName: 'RankedRequest', skipped: 'no requests posted' });
}

if (OWNER) {
  const posted = await post('/requests', {
    title: 'Contract check request', body: 'posted by test/api-contract.mjs', author: OWNER,
  });
  if (posted.status === 201 || posted.status === 200) {
    const prepared = await post('/pledges/prepare', {
      requestId: posted.body.id, owner: OWNER, lockDays: 7, amountNoid: '10',
    });
    if (prepared.status < 300) {
      compare('POST /pledges/prepare', 'PreparedPledge', prepared.body);
      const view = await get(`/pledges/${prepared.body.fundThisAddress}`);
      compare('GET /pledges/:address', 'PledgeView', view.body);
      const close = await post(`/pledges/${prepared.body.fundThisAddress}/close-instructions`, { claimant: OWNER });
      if (close.status < 300) compare('POST close-instructions', 'CloseInstructions', close.body);
      else results.push({ label: 'POST close-instructions', typeName: 'CloseInstructions', skipped: close.body.message });
    } else {
      results.push({ label: 'POST /pledges/prepare', typeName: 'PreparedPledge', skipped: prepared.body.message });
    }
  } else {
    results.push({ label: 'write endpoints', typeName: '-', skipped: posted.body.message });
  }
} else {
  results.push({ label: 'write endpoints', typeName: '-', skipped: 'no owner address given' });
}

let failed = 0;
for (const r of results) {
  if (r.skipped) { console.log(`  skip  ${r.label} — ${r.skipped}`); continue; }
  const ok = r.missing.length === 0;
  if (!ok) failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${r.label} matches ${r.typeName}`);
  if (!ok) console.log(`        missing: ${r.missing.join(', ')}`);
}
console.log(`\n  ${results.filter((r) => !r.skipped && r.missing.length === 0).length} matched, ${failed} failed, ${results.filter((r) => r.skipped).length} skipped\n`);
process.exit(failed ? 1 : 0);
