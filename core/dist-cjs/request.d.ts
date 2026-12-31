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
export type RequestStatus = 'wanted' | 'building' | 'shipped';
export type BuildRequest = {
    id: string;
    title: string;
    body: string;
    /** The wallet that posted it, proven by signature before any write. */
    author: string;
    status: RequestStatus;
    /** The wallet currently building it, once claimed. */
    claimedBy?: string;
    claimedAtHeight?: bigint;
    /** Hidden spam stays in the database but leaves the list. */
    hidden?: boolean;
    /** Marked by us when a request is an example, never shown as real. */
    isExample?: boolean;
};
export declare class NotAllowed extends Error {
}
export declare class BadTransition extends Error {
}
/**
 * Prove the caller is the wallet they say they are before any write.
 *
 * The plan: "Proof of wallet ownership is needed before someone can edit a request or
 * claim." The verification itself belongs to whatever signing method the vault test
 * settles on; this is the gate that must not be skipped, and `verified` must come from
 * that check and never from a request body.
 */
export declare function assertWallet(verified: boolean, claimant: string, expected: string): void;
/** A builder takes an unclaimed request. */
export declare function claim(request: BuildRequest, builder: string, atHeight: bigint, verified: boolean): BuildRequest;
/**
 * Move a claimed request along. Only its claimer may, not the author: the person doing
 * the work owns its status, and an author cannot declare someone else's work shipped.
 */
export declare function setStatus(request: BuildRequest, next: RequestStatus, claimant: string, verified: boolean): BuildRequest;
/** Editing a request is the author's alone, and never once work has started. */
export declare function editRequest(request: BuildRequest, edits: {
    title?: string;
    body?: string;
}, claimant: string, verified: boolean): BuildRequest;
/**
 * What the public list shows. Hidden spam is dropped, and an example is always labelled,
 * because the working rules say never to show a sample as if it were real.
 */
export declare function visibleRequests(requests: readonly BuildRequest[]): BuildRequest[];
export declare function displayTitle(request: BuildRequest): string;
