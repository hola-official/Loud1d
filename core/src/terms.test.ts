import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKS_PER_DAY, DEADLINE_HEADROOM_BLOCKS, FEE_FLOOR_MICRONOID, LOCK_DAYS,
  MAX_UNIQUE_MICRONOID, MIN_PLEDGE_MICRONOID, UnsafeFeeCeiling, BadLockLength, PledgeTooSmall,
  assertPledgeWorthClosing,
  buildPledgeTerms, formatNoid, lockBlocks, parseNoid, pledgeScore,
} from './terms.js';

const OWNER = 'o1qqexampleowneraddressforteststwo';

/* ---- the invariant the product rests on -------------------------------------- */

test('every pledge keeps a fee ceiling at or above the floor', () => {
  // If this ever fails, a holder's NOID can be locked forever, because the terms of a
  // vault cannot be changed after it is funded.
  for (const days of LOCK_DAYS) {
    for (const offset of [0n, 1n, 7n, 1000n, MAX_UNIQUE_MICRONOID]) {
      const t = buildPledgeTerms({
        requestId: 'r1', owner: OWNER, lockDays: days,
        currentHeight: 1_000_000n, uniqueOffset: offset,
      });
      assert.ok(
        t.maxFeeMicronoid >= FEE_FLOOR_MICRONOID,
        `ceiling ${t.maxFeeMicronoid} fell below floor ${FEE_FLOOR_MICRONOID}`,
      );
      assert.equal(t.definition.max_fee_micronoid, t.maxFeeMicronoid);
    }
  }
});

test('uniqueness is refused outside its bounds, rather than silently clamped', () => {
  for (const bad of [-1n, MAX_UNIQUE_MICRONOID + 1n, 10n ** 12n]) {
    assert.throws(() => buildPledgeTerms({
      requestId: 'r1', owner: OWNER, lockDays: 7,
      currentHeight: 1_000_000n, uniqueOffset: bad,
    }), UnsafeFeeCeiling);
  }
});

/* ---- addresses are a commitment to terms, so terms must differ ---------------- */

test('two pledges differing only in uniqueOffset get different terms', () => {
  const a = buildPledgeTerms({ requestId: 'r1', owner: OWNER, lockDays: 7, currentHeight: 100n, uniqueOffset: 0n });
  const b = buildPledgeTerms({ requestId: 'r1', owner: OWNER, lockDays: 7, currentHeight: 100n, uniqueOffset: 1n });
  assert.notEqual(a.definition.max_fee_micronoid, b.definition.max_fee_micronoid);
  assert.notDeepEqual(a.definition, b.definition);
});

test('the same inputs always give byte-identical terms', () => {
  // The address is derived from the terms, so this is what makes a pledge rediscoverable.
  const once = buildPledgeTerms({ requestId: 'r1', owner: OWNER, lockDays: 30, currentHeight: 42n, uniqueOffset: 5n });
  const again = buildPledgeTerms({ requestId: 'r1', owner: OWNER, lockDays: 30, currentHeight: 42n, uniqueOffset: 5n });
  assert.deepEqual(once.definition, again.definition);
});

test('the definition carries exactly the four documented keys', () => {
  // The docs say definitions "reject unknown fields", so an extra key breaks createObject.
  const t = buildPledgeTerms({ requestId: 'r1', owner: OWNER, lockDays: 1, currentHeight: 1n, uniqueOffset: 0n });
  assert.deepEqual(
    Object.keys(t.definition).sort(),
    ['kind', 'max_fee_micronoid', 'owner', 'unlock_height'],
  );
  assert.equal(t.definition.kind, 'timelocked_vault');
});

test('u64 fields are bigint, and exact at the top of the range', () => {
  // The node wants bare JSON numbers (strings are rejected), but a JS number would round
  // these, so they travel as bigint and are serialised without a float.
  const t = buildPledgeTerms({
    requestId: 'r1', owner: OWNER, lockDays: 1,
    currentHeight: 18_446_744_073_709_551_000n, uniqueOffset: 0n,
  });
  assert.equal(typeof t.definition.unlock_height, 'bigint');
  assert.equal(typeof t.definition.max_fee_micronoid, 'bigint');
  assert.equal(t.definition.unlock_height, 18_446_744_073_709_551_000n + lockBlocks(1));
});

/* ---- heights -------------------------------------------------------------------- */

test('lock lengths are blocks with headroom, not timestamps', () => {
  assert.equal(lockBlocks(1), BLOCKS_PER_DAY + DEADLINE_HEADROOM_BLOCKS);
  assert.equal(lockBlocks(7), 7n * BLOCKS_PER_DAY + DEADLINE_HEADROOM_BLOCKS);
  assert.equal(lockBlocks(30), 30n * BLOCKS_PER_DAY + DEADLINE_HEADROOM_BLOCKS);
});

test('headroom clears the documented maximum reorg of 17 blocks', () => {
  assert.ok(DEADLINE_HEADROOM_BLOCKS > 17n, 'a deadline inside the reorg window can move');
});

test('only 1, 7 and 30 day locks are allowed', () => {
  for (const bad of [0, 2, 14, 31, -1]) {
    assert.throws(
      () => buildPledgeTerms({
        requestId: 'r1', owner: OWNER,
        lockDays: bad as unknown as 1, currentHeight: 1n, uniqueOffset: 0n,
      }),
      BadLockLength,
    );
  }
});

/* ---- amounts and ranking --------------------------------------------------------- */

test('amounts survive a round trip in micronoid', () => {
  for (const s of ['1', '0.000001', '1.5', '1234.567891', '0']) {
    assert.equal(formatNoid(parseNoid(s)), s === '0.000001' ? '0.000001' : String(Number(s)) === s ? s : s);
  }
  assert.equal(parseNoid('1'), 1_000_000n);
  assert.equal(parseNoid('0.000001'), 1n);
  assert.equal(formatNoid(1_500_000n), '1.5');
  assert.equal(formatNoid(1n), '0.000001');
});

test('amounts finer than a micronoid are refused', () => {
  assert.throws(() => parseNoid('0.0000001'));
  assert.throws(() => parseNoid('abc'));
  assert.throws(() => parseNoid(''));
});

test('score is amount times days, in bigint', () => {
  assert.equal(pledgeScore(1_000_000n, 30), 30_000_000n);
  assert.equal(pledgeScore(1_000_000n, 1), 1_000_000n);
  // A long small lock can outrank a short large one, which is the point of the ranking.
  assert.ok(pledgeScore(2_000_000n, 30) > pledgeScore(50_000_000n, 1));
});

test('score is exact at u64 scale, where a JS number is not', () => {
  // Picked so the product lands above 2^53, where doubles cannot hold every integer.
  const huge = 18_446_744_073_709_551n;
  const score = pledgeScore(huge, 30);
  assert.equal(score, 553_402_322_211_286_530n);          // exact
  assert.ok(score > BigInt(Number.MAX_SAFE_INTEGER));
  assert.notEqual(BigInt(Number(score)), score);          // a double rounds it
});

/* ---- the fee comes OUT of the vault, so tiny pledges are a trap ------------------ */

test('the fee floor matches the official wallet default of 1 NOID', () => {
  // Core release notes: "Call fee limit (default 1 NOID) is a ceiling for future calls."
  assert.equal(FEE_FLOOR_MICRONOID, 1_000_000n);
  assert.equal(formatNoid(FEE_FLOOR_MICRONOID), '1');
});

test('a pledge too small to pay its own closing fee is refused', () => {
  const ceiling = FEE_FLOOR_MICRONOID;
  for (const tiny of [0n, 1n, parseNoid('0.01'), parseNoid('1'), MIN_PLEDGE_MICRONOID - 1n]) {
    assert.throws(() => assertPledgeWorthClosing(tiny, ceiling), PledgeTooSmall,
      `should refuse ${formatNoid(tiny)} NOID`);
  }
});

test('a pledge at or above the minimum is accepted', () => {
  for (const fine of [MIN_PLEDGE_MICRONOID, parseNoid('5'), parseNoid('1000')]) {
    assert.doesNotThrow(() => assertPledgeWorthClosing(fine, FEE_FLOOR_MICRONOID));
  }
});

test('the minimum pledge comfortably clears the worst-case fee', () => {
  const worstCeiling = FEE_FLOOR_MICRONOID + MAX_UNIQUE_MICRONOID;
  assert.ok(MIN_PLEDGE_MICRONOID > worstCeiling,
    'a holder could pledge an amount their own fee ceiling could swallow');
});
