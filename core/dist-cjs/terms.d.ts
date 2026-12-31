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
export declare const MICRONOID_PER_NOID = 1000000n;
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
export declare const FEE_FLOOR_MICRONOID = 1000000n;
/** How much uniqueness we are allowed to add on top. Bounds the worst-case fee. */
export declare const MAX_UNIQUE_MICRONOID = 999999n;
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
export declare const MIN_PLEDGE_MICRONOID: bigint;
export declare class PledgeTooSmall extends Error {
}
/**
 * Would closing this pledge cost more than it returns?
 * Call before letting anyone fund a vault.
 */
export declare function assertPledgeWorthClosing(amountMicronoid: bigint, maxFeeMicronoid: bigint): void;
/** Lock lengths the product offers, in days. */
export declare const LOCK_DAYS: readonly [1, 7, 30];
export type LockDays = (typeof LOCK_DAYS)[number];
/** A day is nominally 2,880 blocks at the 30-second target. NOT a time guarantee. */
export declare const BLOCKS_PER_DAY = 2880n;
/**
 * Finality is 18 blocks and the maximum reorg is 17, so a deadline sitting right on the
 * nose can move. Add headroom, as the docs advise around height deadlines.
 */
export declare const DEADLINE_HEADROOM_BLOCKS = 36n;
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
export declare class UnsafeFeeCeiling extends Error {
}
export declare class BadLockLength extends Error {
}
/**
 * How many blocks a lock of this many days is, with headroom.
 * Heights are block counts and emphatically not clocks: the UI must say "about".
 */
export declare function lockBlocks(days: LockDays): bigint;
/**
 * Build the terms for one pledge.
 *
 * `uniqueOffset` must differ for every pledge that shares an owner, a request and a lock
 * length, because without it those pledges would collide onto one address and we could
 * not tell them apart. The backend allocates it (a per-owner counter), never the browser.
 */
export declare function buildPledgeTerms(input: {
    requestId: string;
    owner: string;
    lockDays: LockDays;
    currentHeight: bigint;
    uniqueOffset: bigint;
}): PledgeTerms;
/** Display helper: 1_500_000n -> "1.5" */
export declare function formatNoid(micronoid: bigint): string;
/** "1.5" -> 1_500_000n. Rejects anything finer than a micronoid. */
export declare function parseNoid(text: string): bigint;
/**
 * The ranking score the product is built on: amount * lock length in days, live vaults
 * only. Returned as a bigint because u64 amounts do not fit a JS number.
 */
export declare function pledgeScore(amountMicronoid: bigint, lockDays: LockDays): bigint;
