import { pledgeScore, type LockDays } from './terms.js';
import { countsTowardsRanking, type PledgeState } from './pledge.js';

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
export function rankRequest(requestId: string, pledges: readonly RankablePledge[]): RequestRanking {
  const live = pledges.filter((p) => countsTowardsRanking(p.state));
  const owners = new Set<string>();
  let weight = 0n;
  let locked = 0n;

  for (const p of live) {
    owners.add(p.owner.toLowerCase()); // one wallet is one supporter, however it is typed
    weight += pledgeScore(p.amountMicronoid, p.lockDays);
    locked += p.amountMicronoid;
  }

  return {
    requestId,
    weight,
    supporters: owners.size,
    lockedMicronoid: locked,
    livePledges: live.length,
  };
}

export type RankingMode = 'weight' | 'supporters';

/**
 * Order requests. Ties break by the other ranking, then by id, so the order is total and
 * stable: the same data always lists in the same order, whoever asks.
 */
export function rankRequests(
  rankings: readonly RequestRanking[],
  mode: RankingMode = 'weight',
): RequestRanking[] {
  return [...rankings].sort((a, b) => {
    if (mode === 'weight') {
      if (a.weight !== b.weight) return a.weight > b.weight ? -1 : 1;
      if (a.supporters !== b.supporters) return b.supporters - a.supporters;
    } else {
      if (a.supporters !== b.supporters) return b.supporters - a.supporters;
      if (a.weight !== b.weight) return a.weight > b.weight ? -1 : 1;
    }
    return a.requestId < b.requestId ? -1 : a.requestId > b.requestId ? 1 : 0;
  });
}

/**
 * How concentrated a request's backing is: the largest supporter's share of the weight,
 * as a percentage, rounded down.
 *
 * This is the honest companion to the supporter count. One person can use several
 * wallets, so a high supporter count is not proof of broad support — but a request whose
 * weight is almost all one wallet can at least be SHOWN as such.
 */
export function concentration(pledges: readonly RankablePledge[]): number {
  const live = pledges.filter((p) => countsTowardsRanking(p.state));
  if (live.length === 0) return 0;

  const byOwner = new Map<string, bigint>();
  let total = 0n;
  for (const p of live) {
    const key = p.owner.toLowerCase();
    const w = pledgeScore(p.amountMicronoid, p.lockDays);
    byOwner.set(key, (byOwner.get(key) ?? 0n) + w);
    total += w;
  }
  if (total === 0n) return 0;

  let top = 0n;
  for (const w of byOwner.values()) if (w > top) top = w;
  return Number((top * 100n) / total);
}
