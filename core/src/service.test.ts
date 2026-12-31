import test from 'node:test';
import assert from 'node:assert/strict';
import { ParanoidRpc } from './rpc.js';
import { PledgeTooSmall, FEE_FLOOR_MICRONOID, MIN_PLEDGE_MICRONOID, parseNoid } from './terms.js';
import { ContractsNotActive, PledgeService, RuntimeUnavailable, type PledgeStore } from './service.js';
import type { StoredPledge } from './pledge.js';

const OWNER = 'o1ownerwalletaddress';

/** An in-memory store, so the flow can be tested without a database. */
function fakeStore() {
  const saved = new Map<string, StoredPledge>();
  let offset = 0n;
  const store: PledgeStore = {
    async save(p) { saved.set(p.address, p); },
    async load(a) { return saved.get(a) ?? null; },
    async nextUniqueOffset() { return offset++; },
  };
  return { store, saved };
}

/** A node stand-in. Only the methods the service actually calls. */
function fakeRpc(over: Partial<Record<string, unknown>> = {}) {
  const rpc = new ParanoidRpc('http://127.0.0.1:9601');
  const calls: string[] = [];
  Object.assign(rpc, {
    async getContractProtocol() {
      calls.push('getContractProtocol');
      return {
        runtime_available: true, active_at_next_block: true,
        activation_height: 210537, tip_height: '445000',
        ...(over.protocol as object ?? {}),
      };
    },
    async createObject(def: unknown) {
      calls.push('createObject');
      (calls as unknown as { lastDef?: unknown }).lastDef = def;
      return { address: 'o1vaultaddress', opening_hex: 'ab'.repeat(699) };
    },
    async getObjectStatus() {
      calls.push('getObjectStatus');
      if (over.statusThrows) throw new Error('node down');
      return over.status ?? null;
    },
  });
  return { rpc, calls };
}

const request = {
  requestId: 'r1', owner: OWNER, lockDays: 7 as const,
  intendedAmountMicronoid: parseNoid('10'),
};

/* ---- the guard that had no caller is now on the only path that matters ---------- */

test('a pledge too small to pay its own closing fee is refused before anything moves', async () => {
  const { rpc, calls } = fakeRpc();
  const { store, saved } = fakeStore();
  const service = new PledgeService(rpc, store);

  await assert.rejects(
    () => service.preparePledge({ ...request, intendedAmountMicronoid: parseNoid('0.5') }),
    PledgeTooSmall,
  );
  // Nothing was created and nothing was stored, so no address was ever handed out.
  assert.equal(calls.includes('createObject'), false, 'terms were created for a doomed pledge');
  assert.equal(saved.size, 0, 'a doomed pledge was persisted');
});

test('a pledge at the minimum is accepted and stored with its opening', async () => {
  const { rpc } = fakeRpc();
  const { store, saved } = fakeStore();
  const service = new PledgeService(rpc, store);

  const { stored, terms } = await service.preparePledge({
    ...request, intendedAmountMicronoid: MIN_PLEDGE_MICRONOID,
  });
  assert.equal(stored.address, 'o1vaultaddress');
  assert.equal(stored.openingHex.length, 2 * 699);
  assert.equal(saved.get('o1vaultaddress')?.openingHex, stored.openingHex);
  assert.ok(terms.maxFeeMicronoid >= FEE_FLOOR_MICRONOID);
  // The height came from the node, not from the caller.
  assert.equal(stored.createdAtHeight, 445_000n);
  assert.equal(stored.lockDays, 7, 'the lock length must be stored, not re-derived');
  assert.equal(stored.unlockHeight, 445_000n + (7n * 2_880n + 36n));
});

/* ---- the node's own answers gate everything -------------------------------------- */

test('an inactive contract runtime stops a pledge', async () => {
  const { rpc } = fakeRpc({ protocol: { runtime_available: false } });
  const { store } = fakeStore();
  await assert.rejects(() => new PledgeService(rpc, store).preparePledge(request), RuntimeUnavailable);
});

test('contract spending not yet active stops a pledge', async () => {
  const { rpc } = fakeRpc({ protocol: { active_at_next_block: false } });
  const { store } = fakeStore();
  await assert.rejects(() => new PledgeService(rpc, store).preparePledge(request), ContractsNotActive);
});

test('two pledges for the same request get different terms', async () => {
  const { rpc } = fakeRpc();
  const { store } = fakeStore();
  const service = new PledgeService(rpc, store);
  const a = await service.preparePledge(request);
  const b = await service.preparePledge(request);
  assert.notEqual(a.terms.definition.max_fee_micronoid, b.terms.definition.max_fee_micronoid);
  assert.notEqual(a.terms.uniqueOffset, b.terms.uniqueOffset);
});

/* ---- refresh trusts the node, and nothing else ----------------------------------- */

test('an amount is taken from the node, never from a caller', async () => {
  const { rpc } = fakeRpc({
    status: {
      object: { address: 'o1vaultaddress', opening_hex: 'ab' },
      slot: { slot_index: 2, value: '9999000000', creation_id: '55', owner: OWNER, empty: false },
      matches_opening: true, tip_height: '445100', next_call_height: '0',
    },
  });
  const { store } = fakeStore();
  const service = new PledgeService(rpc, store);
  await service.preparePledge({ ...request, intendedAmountMicronoid: parseNoid('10') });

  const { pledge } = await service.refresh('o1vaultaddress');
  // The caller said 10 NOID; the node says 9999 NOID. The node wins.
  assert.equal(pledge.amountMicronoid, 9_999_000_000n);
  assert.equal(pledge.slotIndex, 2);
  assert.equal(pledge.creationId, '55');
});

test('a node failure does not invent a state', async () => {
  const { rpc } = fakeRpc({ statusThrows: true });
  const { store } = fakeStore();
  const service = new PledgeService(rpc, store);
  await service.preparePledge(request);

  const { state, pledge } = await service.refresh('o1vaultaddress');
  assert.equal(state, 'waiting_for_funds');
  assert.equal(pledge.closed, undefined, 'a failed check must not mark anything closed');
});

test('a slot that does not match our opening is not counted', async () => {
  const { rpc } = fakeRpc({
    status: {
      object: { address: 'o1vaultaddress', opening_hex: 'ab' },
      slot: { slot_index: 0, value: '5000000', creation_id: '1', owner: OWNER, empty: false },
      matches_opening: false, tip_height: '445100', next_call_height: '0',
    },
  });
  const { store } = fakeStore();
  const service = new PledgeService(rpc, store);
  await service.preparePledge(request);
  const { pledge } = await service.refresh('o1vaultaddress');
  assert.equal(pledge.amountMicronoid, undefined, 'an unmatched slot was recorded as ours');
});

/* ---- closing ---------------------------------------------------------------------- */

test('only the owner is given close instructions', async () => {
  const { rpc } = fakeRpc({
    status: {
      object: { address: 'o1vaultaddress', opening_hex: 'ab' },
      slot: { slot_index: 0, value: '5000000', creation_id: '9', owner: OWNER, empty: false },
      matches_opening: true, tip_height: '445100', next_call_height: '0',
    },
  });
  const { store } = fakeStore();
  const service = new PledgeService(rpc, store);
  await service.preparePledge(request);

  await assert.rejects(() => service.closeInstructions('o1vaultaddress', 'o1someoneelse'));
  const out = await service.closeInstructions('o1vaultaddress', OWNER);
  assert.equal(out.creationId, '9');
  assert.equal(out.canCloseNow, false); // still locked
  assert.ok(out.unlockHeight > out.tipHeight);
});
