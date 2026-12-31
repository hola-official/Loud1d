"use strict";
/**
 * Requests and builder claims.
 *
 * These live on the Loud1d server, not on chain, and the README says so. Only the
 * **pledges** are on chain. That split is deliberate: nothing here can move anyone's
 * NOID, so a server mistake cannot cost a holder money.
 *
 * What this file protects is honesty of the list: who may claim, who may change a status,
 * and who may edit a request.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BadTransition = exports.NotAllowed = void 0;
exports.assertWallet = assertWallet;
exports.claim = claim;
exports.setStatus = setStatus;
exports.editRequest = editRequest;
exports.visibleRequests = visibleRequests;
exports.displayTitle = displayTitle;
class NotAllowed extends Error {
}
exports.NotAllowed = NotAllowed;
class BadTransition extends Error {
}
exports.BadTransition = BadTransition;
/** The only moves permitted, and who may make each. */
const TRANSITIONS = {
    wanted: ['building'],
    building: ['shipped', 'wanted'], // a builder may give it back
    shipped: [], // shipped is final; post a new request instead
};
/**
 * Prove the caller is the wallet they say they are before any write.
 *
 * The plan: "Proof of wallet ownership is needed before someone can edit a request or
 * claim." The verification itself belongs to whatever signing method the vault test
 * settles on; this is the gate that must not be skipped, and `verified` must come from
 * that check and never from a request body.
 */
function assertWallet(verified, claimant, expected) {
    if (!verified)
        throw new NotAllowed('wallet ownership was not proven');
    if (claimant.toLowerCase() !== expected.toLowerCase()) {
        throw new NotAllowed('that wallet does not own this');
    }
}
/** A builder takes an unclaimed request. */
function claim(request, builder, atHeight, verified) {
    if (!verified)
        throw new NotAllowed('wallet ownership was not proven');
    if (request.hidden)
        throw new NotAllowed('this request is hidden');
    if (request.status !== 'wanted') {
        throw new BadTransition(`a request that is already ${request.status} cannot be claimed`);
    }
    if (request.claimedBy)
        throw new BadTransition('somebody is already building this');
    return { ...request, status: 'building', claimedBy: builder, claimedAtHeight: atHeight };
}
/**
 * Move a claimed request along. Only its claimer may, not the author: the person doing
 * the work owns its status, and an author cannot declare someone else's work shipped.
 */
function setStatus(request, next, claimant, verified) {
    if (!verified)
        throw new NotAllowed('wallet ownership was not proven');
    if (!TRANSITIONS[request.status].includes(next)) {
        throw new BadTransition(`cannot go from ${request.status} to ${next}`);
    }
    if (!request.claimedBy)
        throw new BadTransition('nobody is building this');
    assertWallet(verified, claimant, request.claimedBy);
    // Handing it back clears the claim so somebody else can pick it up.
    if (next === 'wanted') {
        const { claimedBy: _c, claimedAtHeight: _h, ...rest } = request;
        return { ...rest, status: 'wanted' };
    }
    return { ...request, status: next };
}
/** Editing a request is the author's alone, and never once work has started. */
function editRequest(request, edits, claimant, verified) {
    assertWallet(verified, claimant, request.author);
    if (request.status !== 'wanted') {
        throw new NotAllowed('a request cannot be rewritten once somebody is building it');
    }
    const title = (edits.title ?? request.title).trim();
    const body = (edits.body ?? request.body).trim();
    if (!title)
        throw new NotAllowed('a request needs a title');
    return { ...request, title: title.slice(0, 120), body: body.slice(0, 4_000) };
}
/**
 * What the public list shows. Hidden spam is dropped, and an example is always labelled,
 * because the working rules say never to show a sample as if it were real.
 */
function visibleRequests(requests) {
    return requests.filter((r) => !r.hidden);
}
function displayTitle(request) {
    return request.isExample ? `[EXAMPLE] ${request.title}` : request.title;
}
