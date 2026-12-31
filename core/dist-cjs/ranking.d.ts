import { type LockDays } from './terms.js';
import { type PledgeState } from './pledge.js';
/**
 * How requests are ordered.
 *
 * The plan defines two rankings on purpose:
 *
 *   1. **Weight** — `locked amount x lock length in days`, live vaults only. Someone
 *      willing to lock for 30 days is saying more than someone locking for a day.
 *   2. **Supporters** — how many distinct wallets back it, "so one whale does not decide
 *      everything".
 *
 * Both numbers are returned for every request, and the UI is required to show both, so
 * anyone can check a rank rather than trust it.
 *
 * Only `locked` and `unlockable` pledges count. A vault still inside the reorg window
 * might never have existed, and "closed vaults stop counting" — a holder who has taken
 * their NOID back is no longer backing anything.
 */
export type RankablePledge = {
    owner: string;
    amountMicronoid: bigint;
    lockDays: LockDays;
    state: PledgeState;
};
export type RequestRanking = {
    requestId: string;
    /** amount x days, summed over live pledges. The default ordering. */
    weight: bigint;
    /** Distinct wallets with a live pledge. */
    supporters: number;
    /** Total NOID locked right now, shown beside the weight so the sum is checkable. */
    lockedMicronoid: bigint;
    /** Live pledges, which can exceed `supporters` when one wallet pledges twice. */
    livePledges: number;
};
/** Tally one request from its pledges. */
export declare function rankRequest(requestId: string, pledges: readonly RankablePledge[]): RequestRanking;
export type RankingMode = 'weight' | 'supporters';
/**
 * Order requests. Ties break by the other ranking, then by id, so the order is total and
 * stable: the same data always lists in the same order, whoever asks.
 */
export declare function rankRequests(rankings: readonly RequestRanking[], mode?: RankingMode): RequestRanking[];
/**
 * How concentrated a request's backing is: the largest supporter's share of the weight,
 * as a percentage, rounded down.
 *
 * This is the honest companion to the supporter count. One person can use several
 * wallets, so a high supporter count is not proof of broad support — but a request whose
 * weight is almost all one wallet can at least be SHOWN as such.
 */
export declare function concentration(pledges: readonly RankablePledge[]): number;
