"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.lockBlocks = exports.PledgeService = exports.RuntimeUnavailable = exports.ContractsNotActive = void 0;
const terms_js_1 = require("./terms.js");
Object.defineProperty(exports, "lockBlocks", { enumerable: true, get: function () { return terms_js_1.lockBlocks; } });
const pledge_js_1 = require("./pledge.js");
class ContractsNotActive extends Error {
}
exports.ContractsNotActive = ContractsNotActive;
class RuntimeUnavailable extends Error {
}
exports.RuntimeUnavailable = RuntimeUnavailable;
class PledgeService {
    rpc;
    store;
    constructor(rpc, store) {
        this.rpc = rpc;
        this.store = store;
    }
    /**
     * Build and persist the terms for a pledge, and return the address to fund.
     *
     * Nothing is broadcast and nothing is charged: `createObject` only validates terms.
     * The opening is saved before the address is handed out, because it cannot be
     * recovered from the chain — losing it loses the ability to find the vault at all.
     */
    async preparePledge(request) {
        const protocol = await this.rpc.getContractProtocol();
        if (protocol.runtime_available !== true) {
            throw new RuntimeUnavailable('the node reports the contract runtime is unavailable');
        }
        if (protocol.active_at_next_block !== true) {
            throw new ContractsNotActive(`contract spending is not active yet (activation height ` +
                `${protocol.activation_height})`);
        }
        const tipHeight = BigInt(protocol.tip_height ?? '0');
        const uniqueOffset = await this.store.nextUniqueOffset(request.owner, request.requestId, request.lockDays);
        const terms = (0, terms_js_1.buildPledgeTerms)({
            requestId: request.requestId,
            owner: request.owner,
            lockDays: request.lockDays,
            currentHeight: tipHeight,
            uniqueOffset,
        });
        // THE GUARD. The closing fee is taken out of the vault, so a pledge that cannot pay
        // its own fee returns nothing. Refuse before any money moves, never after.
        (0, terms_js_1.assertPledgeWorthClosing)(request.intendedAmountMicronoid, terms.maxFeeMicronoid);
        const info = await this.rpc.createObject(terms.definition);
        const stored = {
            openingHex: info.opening_hex,
            address: info.address,
            requestId: request.requestId,
            owner: request.owner,
            unlockHeight: terms.unlockHeight,
            lockDays: request.lockDays,
            createdAtHeight: tipHeight,
        };
        // Save the opening BEFORE anyone is told where to send money.
        await this.store.save(stored);
        return { terms, stored };
    }
    /** Ask our own node what really happened, and update what we store. */
    async refresh(address) {
        const pledge = await this.store.load(address);
        if (!pledge)
            throw new Error(`no pledge stored for ${address}`);
        let status = null;
        try {
            status = await this.rpc.getObjectStatus(pledge.openingHex, pledge.slotIndex ?? 0);
        }
        catch {
            // An RPC failure is not evidence of anything. Report the state we already knew
            // rather than inventing a worse one.
            status = null;
        }
        const view = (0, pledge_js_1.readChainView)(status);
        const state = (0, pledge_js_1.pledgeState)(pledge, view);
        if (view.slot && view.matchesOpening) {
            const updated = {
                ...pledge,
                slotIndex: view.slot.slot_index,
                creationId: pledge.creationId ?? view.slot.creation_id,
                firstSeenHeight: pledge.firstSeenHeight ?? view.tipHeight,
                // The amount comes from the node, never from a caller.
                amountMicronoid: BigInt(view.slot.value),
                closed: state === 'closed' ? true : pledge.closed,
            };
            await this.store.save(updated);
            return { pledge: updated, state };
        }
        return { pledge, state };
    }
    /**
     * Check a holder may close this vault, and hand back what they need to do it.
     * Loud1d never closes anything itself: only the owner's own wallet can.
     */
    async closeInstructions(address, claimant) {
        const pledge = await this.store.load(address);
        if (!pledge)
            throw new Error(`no pledge stored for ${address}`);
        const status = await this.rpc.getObjectStatus(pledge.openingHex, pledge.slotIndex ?? 0);
        const view = (0, pledge_js_1.readChainView)(status);
        (0, pledge_js_1.assertOwnedBy)(pledge, view, claimant);
        const state = (0, pledge_js_1.pledgeState)(pledge, view);
        return {
            state,
            canCloseNow: state === 'unlockable',
            openingHex: pledge.openingHex,
            slotIndex: view.slot?.slot_index ?? pledge.slotIndex ?? 0,
            creationId: view.slot?.creation_id ?? pledge.creationId ?? null,
            unlockHeight: pledge.unlockHeight,
            tipHeight: view.tipHeight,
        };
    }
}
exports.PledgeService = PledgeService;
