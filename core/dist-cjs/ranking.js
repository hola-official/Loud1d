"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rankRequest = rankRequest;
exports.rankRequests = rankRequests;
exports.concentration = concentration;
const terms_js_1 = require("./terms.js");
const pledge_js_1 = require("./pledge.js");
/** Tally one request from its pledges. */
function rankRequest(requestId, pledges) {
    const live = pledges.filter((p) => (0, pledge_js_1.countsTowardsRanking)(p.state));
    const owners = new Set();
    let weight = 0n;
    let locked = 0n;
    for (const p of live) {
        owners.add(p.owner.toLowerCase()); // one wallet is one supporter, however it is typed
        weight += (0, terms_js_1.pledgeScore)(p.amountMicronoid, p.lockDays);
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
/**
 * Order requests. Ties break by the other ranking, then by id, so the order is total and
 * stable: the same data always lists in the same order, whoever asks.
 */
function rankRequests(rankings, mode = 'weight') {
    return [...rankings].sort((a, b) => {
        if (mode === 'weight') {
            if (a.weight !== b.weight)
                return a.weight > b.weight ? -1 : 1;
            if (a.supporters !== b.supporters)
                return b.supporters - a.supporters;
        }
        else {
            if (a.supporters !== b.supporters)
                return b.supporters - a.supporters;
            if (a.weight !== b.weight)
                return a.weight > b.weight ? -1 : 1;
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
function concentration(pledges) {
    const live = pledges.filter((p) => (0, pledge_js_1.countsTowardsRanking)(p.state));
    if (live.length === 0)
        return 0;
    const byOwner = new Map();
    let total = 0n;
    for (const p of live) {
        const key = p.owner.toLowerCase();
        const w = (0, terms_js_1.pledgeScore)(p.amountMicronoid, p.lockDays);
        byOwner.set(key, (byOwner.get(key) ?? 0n) + w);
        total += w;
    }
    if (total === 0n)
        return 0;
    let top = 0n;
    for (const w of byOwner.values())
        if (w > top)
            top = w;
    return Number((top * 100n) / total);
}
