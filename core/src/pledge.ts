import type { ObjectStatus, SlotInfo } from './rpc.js';
import type { LockDays } from './terms.js';

/**
 * What state a pledge is in, decided ONLY from what our own node reports.
 *
 * The plan's rule: "The backend must build the terms itself with `createObject`, then
 * look for them on its own node. Never trust an amount, owner or status sent by the
 * browser." So nothing here takes a caller's word for an amount or a status: every
 * input is either something we stored when we built the terms, or something the node
 * just told us.
 */

export type PledgeState =
  | 'waiting_for_funds'   // terms built, address known, nothing seen on chain
  | 'confirming'          // seen, but not yet buried deep enough to trust
  | 'locked'              // confirmed and before the unlock height
  | 'unlockable'          // at or past the unlock height, holder can close
  | 'closed'              // the holder closed it and took the NOID
  | 'expired';            // never funded, and we have stopped waiting

/**
 * Finality is 18 blocks and the documented maximum reorg is 17. Below this depth a
 * vault "can disappear and come back", so it must not be counted in a ranking yet.
 */
export const CONFIRMATIONS_REQUIRED = 18n;

/** How long we keep watching an address nobody ever funded. */
export const FUNDING_WINDOW_BLOCKS = 2_880n; // about a day

export type StoredPledge = {
  /** Built by us, never supplied by a client. */
  openingHex: string;
  address: string;
  requestId: string;
  owner: string;
  unlockHeight: bigint;
  /**
   * The lock length that was asked for. Stored rather than derived, because the ranking
   * weights by it and a height difference alone cannot tell 7 days from 7 days minus a
   * reorg allowance.
   */
  lockDays: LockDays;
  /** Height at which we created the terms, for the funding window. */
  createdAtHeight: bigint;
  /** Set once seen on chain. Slots are reused, so the pair identifies the instance. */
  slotIndex?: number;
  creationId?: string;
  firstSeenHeight?: bigint;
  /** What the node reported the instance holds. Never what a browser claimed. */
  amountMicronoid?: bigint;
  closed?: boolean;
};

export type ChainView = {
  tipHeight: bigint;
  /** The live slot for these terms, if the node sees one. */
  slot: SlotInfo | null;
  /** True only when the node confirms the slot really belongs to our opening. */
  matchesOpening: boolean;
};

export class OwnerMismatch extends Error {}

/**
 * Read the node's answer into something we can store.
 *
 * `matches_opening` is checked rather than assumed: an address alone does not prove the
 * instance was created from the terms we think it was.
 */
export function readChainView(status: ObjectStatus | null): ChainView {
  if (!status) return { tipHeight: 0n, slot: null, matchesOpening: false };
  return {
    tipHeight: BigInt(status.tip_height),
    slot: status.slot && !status.slot.empty ? status.slot : null,
    matchesOpening: Boolean(status.matches_opening),
  };
}

/**
 * The state machine. Pure, so it can be tested without a node.
 *
 * Deliberately conservative: anything unexpected lands in a state that does not count
 * towards a ranking, rather than one that does.
 */
export function pledgeState(pledge: StoredPledge, view: ChainView): PledgeState {
  if (pledge.closed) return 'closed';

  // A slot that does not belong to our opening is somebody else's, or a reused slot.
  if (!view.slot || !view.matchesOpening) {
    const waited = view.tipHeight - pledge.createdAtHeight;
    if (view.tipHeight > 0n && waited > FUNDING_WINDOW_BLOCKS) return 'expired';
    return 'waiting_for_funds';
  }

  // Slots are reused with fresh creation ids. If the creation id moved on, the vault we
  // were watching is gone, and this is a different one.
  if (pledge.creationId && view.slot.creation_id !== pledge.creationId) return 'closed';

  const seenAt = pledge.firstSeenHeight ?? view.tipHeight;
  const depth = view.tipHeight - seenAt;
  if (depth < CONFIRMATIONS_REQUIRED) return 'confirming';

  return view.tipHeight >= pledge.unlockHeight ? 'unlockable' : 'locked';
}

/**
 * Only these states represent NOID that is really locked behind a request, so only
 * these count. "Closed vaults stop counting", and a vault still inside the reorg window
 * might never have existed.
 */
export function countsTowardsRanking(state: PledgeState): boolean {
  return state === 'locked' || state === 'unlockable';
}

/**
 * Confirm a vault is the holder's own before showing them a close button.
 * The owner is part of the terms, so the node's slot owner must match what we stored.
 */
export function assertOwnedBy(pledge: StoredPledge, view: ChainView, claimant: string): void {
  if (pledge.owner.toLowerCase() !== claimant.toLowerCase()) {
    throw new OwnerMismatch('this pledge belongs to another wallet');
  }
  if (view.slot && view.slot.owner.toLowerCase() !== pledge.owner.toLowerCase()) {
    throw new OwnerMismatch('the node reports a different owner than the terms we stored');
  }
}

/**
 * Blocks until a locked pledge can be closed, or null if it already can.
 * Heights are block counts, so the UI must present this as "about".
 */
export function blocksUntilUnlock(pledge: StoredPledge, view: ChainView): bigint | null {
  if (view.tipHeight >= pledge.unlockHeight) return null;
  return pledge.unlockHeight - view.tipHeight;
}
