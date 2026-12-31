import { ParanoidRpc } from './rpc.js';
import { lockBlocks, type LockDays, type PledgeTerms } from './terms.js';
import { type PledgeState, type StoredPledge } from './pledge.js';
/**
 * The flow that turns a request for a pledge into a verified vault.
 *
 * This exists because the safety guards in terms.ts had no caller: Graphify's impact
 * graph showed `assertPledgeWorthClosing` reached only from its test. A guard nothing
 * invokes protects nobody, so every path that can lock a holder's NOID goes through here.
 *
 * The plan's rule, enforced rather than trusted: "The backend must build the terms itself
 * with `createObject`, then look for them on its own node. Never trust an amount, owner
 * or status sent by the browser." So the only things a caller supplies are a request id,
 * an owner address, a lock length and an intended amount. Heights, addresses, openings,
 * amounts and states all come from our node.
 */
/** What a caller is allowed to ask for. Nothing here can set a fee ceiling or a height. */
export type PledgeRequest = {
    requestId: string;
    owner: string;
    lockDays: LockDays;
    /** What the holder says they will fund, checked against the minimum before we commit. */
    intendedAmountMicronoid: bigint;
};
export type PreparedPledge = {
    terms: PledgeTerms;
    stored: StoredPledge;
};
export declare class ContractsNotActive extends Error {
}
export declare class RuntimeUnavailable extends Error {
}
/** Something that can persist a pledge. The caller supplies it; core stores nothing. */
export type PledgeStore = {
    save(pledge: StoredPledge): Promise<void>;
    load(address: string): Promise<StoredPledge | null>;
    /** Must allocate a value unique per (owner, requestId, lockDays). */
    nextUniqueOffset(owner: string, requestId: string, lockDays: LockDays): Promise<bigint>;
};
export declare class PledgeService {
    private readonly rpc;
    private readonly store;
    constructor(rpc: ParanoidRpc, store: PledgeStore);
    /**
     * Build and persist the terms for a pledge, and return the address to fund.
     *
     * Nothing is broadcast and nothing is charged: `createObject` only validates terms.
     * The opening is saved before the address is handed out, because it cannot be
     * recovered from the chain — losing it loses the ability to find the vault at all.
     */
    preparePledge(request: PledgeRequest): Promise<PreparedPledge>;
    /** Ask our own node what really happened, and update what we store. */
    refresh(address: string): Promise<{
        pledge: StoredPledge;
        state: PledgeState;
    }>;
    /**
     * Check a holder may close this vault, and hand back what they need to do it.
     * Loud1d never closes anything itself: only the owner's own wallet can.
     */
    closeInstructions(address: string, claimant: string): Promise<{
        state: PledgeState;
        canCloseNow: boolean;
        openingHex: string;
        slotIndex: number;
        creationId: string | null;
        unlockHeight: bigint;
        tipHeight: bigint;
    }>;
}
/** Blocks a lock of this length takes, for showing "about N days" in a UI. */
export { lockBlocks };
