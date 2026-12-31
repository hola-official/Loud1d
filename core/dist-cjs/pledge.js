"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OwnerMismatch = exports.FUNDING_WINDOW_BLOCKS = exports.CONFIRMATIONS_REQUIRED = void 0;
exports.readChainView = readChainView;
exports.pledgeState = pledgeState;
exports.countsTowardsRanking = countsTowardsRanking;
exports.assertOwnedBy = assertOwnedBy;
exports.blocksUntilUnlock = blocksUntilUnlock;
/**
 * Finality is 18 blocks and the documented maximum reorg is 17. Below this depth a
 * vault "can disappear and come back", so it must not be counted in a ranking yet.
 */
exports.CONFIRMATIONS_REQUIRED = 18n;
/** How long we keep watching an address nobody ever funded. */
exports.FUNDING_WINDOW_BLOCKS = 2880n; // about a day
class OwnerMismatch extends Error {
}
exports.OwnerMismatch = OwnerMismatch;
/**
 * Read the node's answer into something we can store.
 *
 * `matches_opening` is checked rather than assumed: an address alone does not prove the
 * instance was created from the terms we think it was.
 */
function readChainView(status) {
    if (!status)
        return { tipHeight: 0n, slot: null, matchesOpening: false };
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
function pledgeState(pledge, view) {
    if (pledge.closed)
        return 'closed';
    // A slot that does not belong to our opening is somebody else's, or a reused slot.
    if (!view.slot || !view.matchesOpening) {
        const waited = view.tipHeight - pledge.createdAtHeight;
        if (view.tipHeight > 0n && waited > exports.FUNDING_WINDOW_BLOCKS)
            return 'expired';
        return 'waiting_for_funds';
    }
    // Slots are reused with fresh creation ids. If the creation id moved on, the vault we
    // were watching is gone, and this is a different one.
    if (pledge.creationId && view.slot.creation_id !== pledge.creationId)
        return 'closed';
    const seenAt = pledge.firstSeenHeight ?? view.tipHeight;
    const depth = view.tipHeight - seenAt;
    if (depth < exports.CONFIRMATIONS_REQUIRED)
        return 'confirming';
    return view.tipHeight >= pledge.unlockHeight ? 'unlockable' : 'locked';
}
/**
 * Only these states represent NOID that is really locked behind a request, so only
 * these count. "Closed vaults stop counting", and a vault still inside the reorg window
 * might never have existed.
 */
function countsTowardsRanking(state) {
    return state === 'locked' || state === 'unlockable';
}
/**
 * Confirm a vault is the holder's own before showing them a close button.
 * The owner is part of the terms, so the node's slot owner must match what we stored.
 */
function assertOwnedBy(pledge, view, claimant) {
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
function blocksUntilUnlock(pledge, view) {
    if (view.tipHeight >= pledge.unlockHeight)
        return null;
    return pledge.unlockHeight - view.tipHeight;
}
