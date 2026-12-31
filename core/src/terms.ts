/**
 * Vault terms for a pledge.
 *
 * A `timelocked_vault` has exactly three fields — `owner`, `unlock_height`,
 * `max_fee_micronoid` — and the docs say definitions "reject unknown fields". There is
 * **no memo**, so nothing in a vault says which request it supports. Its address is a
 * commitment to the terms, so identical terms give an identical address.
 *
 * The plan's answer was to vary `max_fee_micronoid` to make each pledge unique. That is
 * right in shape and DANGEROUS in the obvious implementation, because that field is the
 * fee ceiling for the closing call:
 *
 *   docs: "Too little balance or a ceiling below the required fee can prevent a call."
 *
 * A ceiling set too low means the close fails, and since the terms cannot change, the
 * holder's NOID stays locked. For a product whose whole promise is "holders take their
 * NOID back", that is the worst bug available.
 *
 * So uniqueness is only ever added ABOVE a floor that is already generous, never by
 * reducing the ceiling. `FEE_FLOOR_MICRONOID` is the safety property, and
 * `terms.test.ts` asserts it for every pledge index.
 */

/** 1 NOID = 1,000,000 micronoid. RPC speaks integer micronoid. */
export const MICRONOID_PER_NOID = 1_000_000n;

/**
 * The lowest fee ceiling we will ever put on a vault.
 *
 * 1 NOID, matching the official wallet's own default: the Core release notes say "Call
 * fee limit (default 1 NOID) is a ceiling for future calls." An earlier guess of
 * 0.05 NOID was 20x too low.
 *
 * Headroom is nearly free, because a call spends its fee from the contract balance only
 * up to what the close actually costs. Too little is unrecoverable. So this errs high.
 */
export const FEE_FLOOR_MICRONOID = 1_000_000n;

/** How much uniqueness we are allowed to add on top. Bounds the worst-case fee. */
export const MAX_UNIQUE_MICRONOID = 999_999n;

/**
 * The smallest pledge we will accept.
 *
 * The closing fee comes OUT OF THE VAULT, so a pledge worth less than the fee cannot pay
 * to be released: the holder would get nothing back and would have paid to learn that.
 * Four times the fee ceiling leaves the holder clearly ahead even in the worst case.
 *
 * The hackathon's own voting also requires locking at least 1 NOID, so this is in
 * keeping with what holders already expect.
 */
export const MIN_PLEDGE_MICRONOID = FEE_FLOOR_MICRONOID * 4n;

export class PledgeTooSmall extends Error {}

/**
 * Would closing this pledge cost more than it returns?
 * Call before letting anyone fund a vault.
 */
export function assertPledgeWorthClosing(amountMicronoid: bigint, maxFeeMicronoid: bigint): void {
  if (amountMicronoid < MIN_PLEDGE_MICRONOID) {
    throw new PledgeTooSmall(
      `a pledge of ${formatNoid(amountMicronoid)} NOID is below the ${formatNoid(MIN_PLEDGE_MICRONOID)} ` +
      `NOID minimum; the closing fee comes out of the vault, so it may return nothing`,
    );
  }
  if (amountMicronoid <= maxFeeMicronoid) {
    throw new PledgeTooSmall(
      `a pledge of ${formatNoid(amountMicronoid)} NOID does not exceed its own fee ceiling ` +
      `of ${formatNoid(maxFeeMicronoid)} NOID`,
    );
  }
}

/** Lock lengths the product offers, in days. */
export const LOCK_DAYS = [1, 7, 30] as const;
export type LockDays = (typeof LOCK_DAYS)[number];

/** A day is nominally 2,880 blocks at the 30-second target. NOT a time guarantee. */
export const BLOCKS_PER_DAY = 2_880n;

/**
 * Finality is 18 blocks and the maximum reorg is 17, so a deadline sitting right on the
 * nose can move. Add headroom, as the docs advise around height deadlines.
 */
export const DEADLINE_HEADROOM_BLOCKS = 36n;

/**
 * MEASURED against a real node: `createObject` wants u64 as bare JSON numbers and
 * rejects strings with `invalid type: string "20", expected u64`. They are held as
 * bigint here and serialised as bare numbers by `stringifyWithBigInt`, so nothing is
 * ever rounded through a float.
 */
export type VaultDefinition = {
  kind: 'timelocked_vault';
  owner: string;
  unlock_height: bigint;
  max_fee_micronoid: bigint;
};

export type PledgeTerms = {
  definition: VaultDefinition;
  /** What we must store to know which request this vault belongs to. */
  requestId: string;
  owner: string;
  lockDays: LockDays;
  unlockHeight: bigint;
  maxFeeMicronoid: bigint;
  /** The uniqueness component, kept so a collision can be diagnosed. */
  uniqueOffset: bigint;
};

export class UnsafeFeeCeiling extends Error {}
export class BadLockLength extends Error {}

/**
 * How many blocks a lock of this many days is, with headroom.
 * Heights are block counts and emphatically not clocks: the UI must say "about".
 */
export function lockBlocks(days: LockDays): bigint {
  if (!LOCK_DAYS.includes(days)) throw new BadLockLength(`lock must be 1, 7 or 30 days, not ${days}`);
  return BigInt(days) * BLOCKS_PER_DAY + DEADLINE_HEADROOM_BLOCKS;
}

/**
 * Build the terms for one pledge.
 *
 * `uniqueOffset` must differ for every pledge that shares an owner, a request and a lock
 * length, because without it those pledges would collide onto one address and we could
 * not tell them apart. The backend allocates it (a per-owner counter), never the browser.
 */
export function buildPledgeTerms(input: {
  requestId: string;
  owner: string;
  lockDays: LockDays;
  currentHeight: bigint;
  uniqueOffset: bigint;
}): PledgeTerms {
  const { requestId, owner, lockDays, currentHeight, uniqueOffset } = input;

  if (uniqueOffset < 0n || uniqueOffset > MAX_UNIQUE_MICRONOID) {
    throw new UnsafeFeeCeiling(`uniqueOffset ${uniqueOffset} is outside 0..${MAX_UNIQUE_MICRONOID}`);
  }
  if (currentHeight < 0n) throw new BadLockLength('currentHeight cannot be negative');

  const unlockHeight = currentHeight + lockBlocks(lockDays);

  // Uniqueness ONLY ever adds to a ceiling that is already safe.
  const maxFeeMicronoid = FEE_FLOOR_MICRONOID + uniqueOffset;

  // Belt and braces: the invariant the whole product rests on.
  if (maxFeeMicronoid < FEE_FLOOR_MICRONOID) {
    throw new UnsafeFeeCeiling('fee ceiling fell below the floor; refusing to lock funds');
  }

  return {
    definition: {
      kind: 'timelocked_vault',
      owner,
      unlock_height: unlockHeight,
      max_fee_micronoid: maxFeeMicronoid,
    },
    requestId, owner, lockDays, unlockHeight, maxFeeMicronoid, uniqueOffset,
  };
}

/** Display helper: 1_500_000n -> "1.5" */
export function formatNoid(micronoid: bigint): string {
  const whole = micronoid / MICRONOID_PER_NOID;
  const frac = (micronoid % MICRONOID_PER_NOID).toString().padStart(6, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/** "1.5" -> 1_500_000n. Rejects anything finer than a micronoid. */
export function parseNoid(text: string): bigint {
  const m = text.trim().match(/^(\d*)(?:\.(\d{1,6}))?$/);
  if (!m || (!m[1] && !m[2])) throw new Error(`not an amount: ${text}`);
  return BigInt(m[1] || '0') * MICRONOID_PER_NOID + BigInt((m[2] ?? '').padEnd(6, '0') || '0');
}

/**
 * The ranking score the product is built on: amount * lock length in days, live vaults
 * only. Returned as a bigint because u64 amounts do not fit a JS number.
 */
export function pledgeScore(amountMicronoid: bigint, lockDays: LockDays): bigint {
  return amountMicronoid * BigInt(lockDays);
}
