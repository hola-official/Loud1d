// The Jan 1 vault test from the plan, in one script.
//
// Parano1d has NO public testnet and NO faucet: mainnet is the only network, so steps
// that fund or close move REAL NOID. The plan's rule is "confirm with Muhammed before
// any transaction", so this script will not spend anything unless you pass --spend, and
// even then it uses the smallest amount you give it.
//
//   node vault-test.mjs                 # free steps only: protocol + terms + determinism
//   node vault-test.mjs --spend 0.01    # the full five-step test, spending 0.01 NOID
//
// Free steps are genuinely free: the docs say createObject "does not broadcast or
// charge", and getContractProtocol only reads.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ParanoidRpc, DEFAULT_RPC_URL, buildCloseRequest,
} from '../core/dist/rpc.js';
import { buildPledgeTerms, formatNoid, parseNoid, FEE_FLOOR_MICRONOID } from '../core/dist/terms.js';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const spendIndex = argv.indexOf('--spend');
const SPEND = spendIndex >= 0;
const SPEND_NOID = SPEND ? (argv[spendIndex + 1] ?? '0.01') : null;
const OWNER = process.env.LOUD1D_TEST_OWNER ?? '';
const RPC_URL = process.env.PARANOID_RPC_URL ?? DEFAULT_RPC_URL;

// A tiny lock, so the test finishes in minutes rather than a day.
const TEST_LOCK_BLOCKS = BigInt(process.env.LOUD1D_TEST_BLOCKS ?? '20');

const line = (s = '') => console.log(s);
const ok = (s) => console.log(`  ok   ${s}`);
const bad = (s) => console.log(`  FAIL ${s}`);
const note = (s) => console.log(`       ${s}`);

const record = { startedAt: new Date().toISOString(), rpcUrl: RPC_URL, steps: [] };
function save() {
  try {
    mkdirSync(resolve(here, '../reports'), { recursive: true });
    writeFileSync(resolve(here, '../reports/vault-test.json'), JSON.stringify(record, null, 2));
  } catch (e) { note(`could not save the report: ${e.message}`); }
}

line();
line('Loud1d vault test');
line(`  node: ${RPC_URL}`);
line(`  mode: ${SPEND ? `WILL SPEND up to ${SPEND_NOID} NOID of REAL money` : 'free steps only (nothing is broadcast)'}`);
line();

const rpc = new ParanoidRpc(RPC_URL);

/* -- 0. is there a node at all, with the contract runtime up? ------------------- */

let protocol;
try {
  protocol = await rpc.getContractProtocol();
  ok('node answered getContractProtocol');
  note(`runtime_available: ${protocol.runtime_available}`);
  record.steps.push({ step: 'protocol', ok: true, protocol });
  if (protocol.runtime_available === false) {
    bad('the contract runtime is NOT available: fund, preview and call will all refuse');
  }
} catch (e) {
  bad(`no node: ${e.message}`);
  note('Install Parano1d Core (parano1d + parano1d-cli ship together), run');
  note('  parano1d --check-hardware     (last line must be NODE READY)');
  note('  parano1d                      (then: parano1d-cli status)');
  note('RPC listens on 127.0.0.1:9601 and must never be exposed.');
  record.steps.push({ step: 'protocol', ok: false, error: e.message });
  save();
  process.exit(1);
}

/* -- 1. build terms, and check an address really is a commitment to them -------- */

if (!OWNER) {
  bad('set LOUD1D_TEST_OWNER to the wallet address that will own the test vault');
  note('Nothing was spent. Re-run with it set.');
  save();
  process.exit(1);
}

const tipHeight = BigInt(protocol.tip_height ?? '0');
note(`tip height: ${tipHeight}`);
if (protocol.active_at_next_block !== true) {
  bad(`contract spending is NOT active yet (activation height ${protocol.activation_height})`);
  note('Wait for the node to pass it, or for the chain to reach it.');
  save();
  process.exit(1);
}
ok(`contract spending is active (activation height ${protocol.activation_height})`);

const terms = buildPledgeTerms({
  requestId: 'vault-test', owner: OWNER, lockDays: 1,
  currentHeight: tipHeight, uniqueOffset: 0n,
});
// Override the lock to something short, only for this test.
terms.definition.unlock_height = tipHeight + TEST_LOCK_BLOCKS;

const first = await rpc.createObject(terms.definition);
ok(`createObject returned an address: ${first.address}`);
note(`opening_hex is ${first.opening_hex.length / 2} bytes; KEEP IT, it cannot be recovered from the chain`);

const again = await rpc.createObject(terms.definition);
if (again.address === first.address && again.opening_hex === first.opening_hex) {
  ok('identical terms give an identical address (so pledges MUST differ in their terms)');
} else {
  bad('identical terms gave a different address: the uniqueness scheme is unnecessary');
  note(`  ${first.address}`);
  note(`  ${again.address}`);
}

// And that a different fee ceiling really does separate two pledges.
const other = await rpc.createObject({
  ...terms.definition,
  max_fee_micronoid: FEE_FLOOR_MICRONOID + 1n,
});
if (other.address !== first.address) {
  ok('a one-micronoid change in the fee ceiling gives a different address');
} else {
  bad('the fee ceiling does NOT affect the address: find another way to separate pledges');
}
record.steps.push({
  step: 'terms', ok: true,
  address: first.address, openingHex: first.opening_hex,
  definition: { ...terms.definition, unlock_height: terms.definition.unlock_height.toString(),
    max_fee_micronoid: terms.definition.max_fee_micronoid.toString() },
  deterministic: again.address === first.address,
  ceilingSeparates: other.address !== first.address,
});
save();

if (!SPEND) {
  line();
  line('  Free steps done. Nothing was broadcast and nothing was spent.');
  line('  The remaining steps (fund, verify, early close must fail, close) move REAL NOID.');
  line('  Re-run with --spend 0.01 once you have decided to.');
  line(`  Report: ${resolve(here, '../reports/vault-test.json')}`);
  line();
  process.exit(0);
}

/* -- 2..5. the steps that cost real money --------------------------------------- */

const amount = parseNoid(String(SPEND_NOID));
line();
line(`  Spending ${formatNoid(amount)} NOID of real money.`);

const funded = await rpc.walletFundObject(first.opening_hex, amount.toString(), '0', OWNER);
ok(`funded: ${JSON.stringify(funded).slice(0, 160)}`);
record.steps.push({ step: 'fund', ok: true, amount: amount.toString(), funded });
save();

// 3. find it on our own node, and match the opening.
let slot = null;
for (let i = 0; i < 40 && !slot; i++) {
  await new Promise((r) => setTimeout(r, 15_000));
  const inst = await rpc.getObjectInstances(first.opening_hex, 0, 64).catch(() => null);
  const live = inst?.slots?.find((s) => !s.empty);
  if (live) {
    slot = live;
    ok(`vault confirmed after about ${(i + 1) * 15}s at slot ${live.slot_index}, creation_id ${live.creation_id}`);
    record.steps.push({ step: 'confirm', ok: true, afterSeconds: (i + 1) * 15, slot: live });
  } else {
    note(`not visible yet (${(i + 1) * 15}s)`);
  }
}
if (!slot) {
  bad('the vault never appeared. Funds may still be in flight: CHECK before re-sending.');
  save();
  process.exit(1);
}

const status = await rpc.getObjectStatus(first.opening_hex, slot.slot_index);
ok(`matches_opening: ${status.matches_opening}, tip ${status.tip_height}, next call at ${status.next_call_height}`);

// 4. closing early must fail.
const close = buildCloseRequest({
  openingHex: first.opening_hex, slotIndex: slot.slot_index, creationId: slot.creation_id,
});
try {
  await rpc.previewObjectCall(close);
  bad('an early close PREVIEWED successfully; the lock is not what we think it is');
  record.steps.push({ step: 'earlyClose', ok: false, note: 'preview succeeded' });
} catch (e) {
  ok(`an early close is refused, as it must be: ${e.message.slice(0, 90)}`);
  record.steps.push({ step: 'earlyClose', ok: true, error: e.message });
}
save();

// 5. close after the unlock height.
const unlockAt = BigInt(terms.definition.unlock_height);
note(`waiting for height ${unlockAt}...`);
for (let i = 0; i < 240; i++) {
  const s = await rpc.getObjectStatus(first.opening_hex, slot.slot_index).catch(() => null);
  if (s && BigInt(s.tip_height) >= unlockAt) break;
  await new Promise((r) => setTimeout(r, 15_000));
}
const preview = await rpc.previewObjectCall(close);
ok(`close previews: ${JSON.stringify(preview).slice(0, 160)}`);
const result = await rpc.walletCallObject(close);
ok(`closed: ${JSON.stringify(result).slice(0, 160)}`);
record.steps.push({ step: 'close', ok: true, preview, result });
save();

line();
line(`  Report: ${resolve(here, '../reports/vault-test.json')}`);
line();
