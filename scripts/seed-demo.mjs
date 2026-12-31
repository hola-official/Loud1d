/**
 * Puts a few labelled EXAMPLE requests on a local Loud1d server, so the UI can be looked
 * at with something in it.
 *
 * Every request it posts is marked `isExample`, so the server prefixes [EXAMPLE] to the
 * title wherever it appears. The working rules forbid showing a sample as if it were real.
 *
 * It does NOT invent locks or supporters. Those numbers come from funded vaults on chain,
 * and nothing here is funded, so every request will honestly show 0 NOID and 0 supporters.
 * Faking them is the one thing this script must never do.
 *
 * Needs a server started with LOUD1D_TRUST_UNSIGNED_WALLETS, because wallet proof is not
 * built yet and writes are otherwise refused.
 */
const BASE = process.argv[2] ?? 'http://127.0.0.1:3010';
const AUTHOR = process.env.LOUD1D_TEST_OWNER
  ?? 'o143as87294yf8yl6ygze99sfsxwphs7kpldkmytn32al3flqqsgysq8ypv4';

const EXAMPLES = [
  {
    title: 'A block explorer that works on a phone',
    body: 'The current one needs a desktop. Most people checking a transaction are standing up, on mobile data, wanting one answer: did it confirm?',
  },
  {
    title: 'A watch-only wallet that does not need the node',
    body: 'So someone can follow an address from a phone without running Core or trusting a third party with a key.',
  },
  {
    title: 'Plain-language docs for contract spending',
    body: 'The API reference is accurate but assumes you already know the model. A page that walks through one vault from creation to closing would save every newcomer the same week.',
  },
  {
    title: 'An unlock reminder service',
    body: 'Nothing returns automatically on Parano1d. People will lock coins and forget. An opt-in reminder at the unlock height would prevent real losses.',
  },
];

const health = await (await fetch(`${BASE}/health`)).json();
if (health.walletProof !== 'insecure-development') {
  console.error(
    `\n  The server at ${BASE} has wallet proof set to "${health.walletProof}", so it will\n` +
    '  refuse these writes. Restart it with LOUD1D_TRUST_UNSIGNED_WALLETS set.\n',
  );
  process.exit(1);
}

console.log(`\nSeeding ${EXAMPLES.length} EXAMPLE requests into ${BASE}\n`);

for (const example of EXAMPLES) {
  const response = await fetch(`${BASE}/requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...example, author: AUTHOR, isExample: true }),
  });
  const body = await response.json();
  if (!response.ok) {
    console.log(`  FAIL  ${example.title} — ${body.message}`);
    continue;
  }
  console.log(`  ok    ${example.title}`);
}

const list = await (await fetch(`${BASE}/requests`)).json();
console.log(`\n  ${list.requests.length} requests now listed. Every one is labelled:\n`);
for (const r of list.requests) {
  console.log(`    ${r.title}`);
  console.log(`      ${r.lockedNoid} NOID · ${r.supporters} supporters · ${r.status}`);
}
console.log(
  '\n  The zeros are real: nothing is funded, so nothing counts. No invented locks.\n',
);
