import test from 'node:test';
import assert from 'node:assert/strict';
import type { SlotInfo } from './rpc.js';
import {
  CONFIRMATIONS_REQUIRED, FUNDING_WINDOW_BLOCKS, OwnerMismatch,
  assertOwnedBy, blocksUntilUnlock, countsTowardsRanking, pledgeState, readChainView,
  type ChainView, type StoredPledge,
} from './pledge.js';

const OWNER = 'o1ownerwalletaddress';
const base: StoredPledge = {
  openingHex: 'ab', address: 'o1vaultaddress', requestId: 'r1',
  owner: OWNER, unlockHeight: 1_000n, createdAtHeight: 100n, lockDays: 7,
};
const slot = (over: Partial<SlotInfo> = {}): SlotInfo => ({
  slot_index: 0, value: '5000000', creation_id: '77', owner: OWNER, empty: false, ...over,
});
const view = (over: Partial<ChainView> = {}): ChainView => ({
  tipHeight: 500n, slot: slot(), matchesOpening: true, ...over,
});

test('nothing on chain means waiting for funds', () => {
  assert.equal(pledgeState(base, view({ slot: null })), 'waiting_for_funds');
});

test('an unfunded address expires once the window passes', () => {
  const late = view({ slot: null, tipHeight: base.createdAtHeight + FUNDING_WINDOW_BLOCKS + 1n });
  assert.equal(pledgeState(base, late), 'expired');
});

test('a slot that does not match our opening is not our vault', () => {
  // An address alone proves nothing: the node must confirm the opening.
  assert.equal(pledgeState(base, view({ matchesOpening: false })), 'waiting_for_funds');
});

test('a vault inside the reorg window is still confirming', () => {
  const p = { ...base, firstSeenHeight: 495n, creationId: '77' };
  assert.equal(pledgeState(p, view({ tipHeight: 495n + CONFIRMATIONS_REQUIRED - 1n })), 'confirming');
  assert.equal(pledgeState(p, view({ tipHeight: 495n + CONFIRMATIONS_REQUIRED })), 'locked');
});

test('confirmations clear the documented maximum reorg of 17', () => {
  assert.ok(CONFIRMATIONS_REQUIRED > 17n, 'a counted vault could still vanish in a reorg');
});

test('past the unlock height it becomes unlockable', () => {
  const p = { ...base, firstSeenHeight: 200n, creationId: '77' };
  assert.equal(pledgeState(p, view({ tipHeight: 999n })), 'locked');
  assert.equal(pledgeState(p, view({ tipHeight: 1_000n })), 'unlockable');
  assert.equal(pledgeState(p, view({ tipHeight: 5_000n })), 'unlockable');
});

test('a changed creation id means the vault we watched is gone', () => {
  // Slots are reused with fresh creation identifiers, so the slot alone is not identity.
  const p = { ...base, firstSeenHeight: 200n, creationId: '77' };
  assert.equal(pledgeState(p, view({ slot: slot({ creation_id: '78' }) })), 'closed');
});

test('only locked and unlockable count towards a ranking', () => {
  assert.ok(countsTowardsRanking('locked'));
  assert.ok(countsTowardsRanking('unlockable'));
  for (const s of ['waiting_for_funds', 'confirming', 'closed', 'expired'] as const) {
    assert.equal(countsTowardsRanking(s), false, `${s} must not count`);
  }
});

test('a close button is refused to anyone but the owner', () => {
  assert.throws(() => assertOwnedBy(base, view(), 'o1someoneelse'), OwnerMismatch);
  assert.doesNotThrow(() => assertOwnedBy(base, view(), OWNER));
  assert.doesNotThrow(() => assertOwnedBy(base, view(), OWNER.toUpperCase()));
});

test('a node reporting a different owner than our terms is refused', () => {
  assert.throws(
    () => assertOwnedBy(base, view({ slot: slot({ owner: 'o1different' }) }), OWNER),
    OwnerMismatch,
  );
});

test('blocks until unlock is a count, and null once open', () => {
  assert.equal(blocksUntilUnlock(base, view({ tipHeight: 900n })), 100n);
  assert.equal(blocksUntilUnlock(base, view({ tipHeight: 1_000n })), null);
  assert.equal(blocksUntilUnlock(base, view({ tipHeight: 1_200n })), null);
});

test('a missing status reads as an empty view rather than throwing', () => {
  const v = readChainView(null);
  assert.equal(v.slot, null);
  assert.equal(v.matchesOpening, false);
  assert.equal(v.tipHeight, 0n);
  // And an empty view must not expire a pledge that we simply could not check.
  assert.equal(pledgeState(base, v), 'waiting_for_funds');
});

test('u64 heights from the node survive as bigint', () => {
  const v = readChainView({
    object: { address: 'o1', opening_hex: 'ab' },
    slot: slot({ value: '18446744073709551615' }),
    matches_opening: true,
    tip_height: '18446744073709551000',
    next_call_height: '0',
  });
  assert.equal(v.tipHeight, 18_446_744_073_709_551_000n);
  assert.equal(BigInt(v.slot!.value), 18_446_744_073_709_551_615n);
});
