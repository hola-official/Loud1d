"use strict";
/**
 * Typed client for a Parano1d node's contract RPC.
 *
 * Two rules from the docs are enforced here rather than left to discipline:
 *
 *  1. "Contract RPC methods need local owner scope. Never expose the node's RPC to the
 *     internet." `assertLoopback` refuses any non-loopback endpoint outright, so a
 *     stray environment variable cannot quietly point this at a public node.
 *  2. u64 values exceed JavaScript's safe integer range. Responses are parsed with the
 *     numbers left as STRINGS, so nothing is silently rounded on the way in. Callers
 *     convert to bigint deliberately.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ParanoidRpc = exports.NotLoopback = exports.RpcError = exports.DEFAULT_RPC_URL = void 0;
exports.stringifyWithBigInt = stringifyWithBigInt;
exports.assertLoopback = assertLoopback;
exports.parseJsonBigIntSafe = parseJsonBigIntSafe;
exports.buildCloseRequest = buildCloseRequest;
exports.DEFAULT_RPC_URL = 'http://127.0.0.1:9601';
/**
 * u64 travels in opposite directions on the way in and the way out, and MEASURED against
 * a real node, not guessed:
 *
 *   - REQUESTS must carry bare JSON numbers. Sending a string gets
 *     `invalid type: string "20", expected u64` (code -32602).
 *   - RESPONSES must be read with large numbers kept as strings, or JavaScript rounds
 *     anything past 2^53 on the way in.
 *
 * `JSON.stringify` refuses bigint outright, so bigints are emitted through a sentinel
 * and then unquoted, which writes the full value with no float ever involved.
 */
function stringifyWithBigInt(value) {
    const marks = [];
    const text = JSON.stringify(value, (_k, v) => {
        if (typeof v === 'bigint') {
            marks.push(v.toString());
            return `\u0000bigint:${marks.length - 1}\u0000`;
        }
        return v;
    });
    if (text === undefined)
        throw new RpcError('cannot serialise request');
    return text.replace(/"\\u0000bigint:(\d+)\\u0000"/g, (_m, i) => marks[Number(i)]);
}
class RpcError extends Error {
    code;
    data;
    constructor(message, code, data) {
        super(message);
        this.code = code;
        this.data = data;
    }
}
exports.RpcError = RpcError;
class NotLoopback extends Error {
}
exports.NotLoopback = NotLoopback;
/** Refuse anything that is not this machine. */
function assertLoopback(url) {
    let parsed;
    try {
        parsed = new URL(url);
    }
    catch {
        throw new NotLoopback(`not a URL: ${url}`);
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const ok = host === '127.0.0.1' || host === 'localhost' || host === '::1'
        || /^127\./.test(host);
    if (!ok) {
        throw new NotLoopback(`refusing to use ${url}: contract RPC grants owner scope and must never leave this machine`);
    }
}
/**
 * Parse JSON leaving every number as a string, so a u64 is never rounded.
 * JSON.parse's reviver sees the already-lossy value, so the source text is rewritten
 * first: bare numbers become quoted strings.
 */
function parseJsonBigIntSafe(text) {
    const quoted = text.replace(/(:\s*)(-?\d{16,})(\s*[,}\]])/g, (_m, before, digits, after) => `${before}"${digits}"${after}`);
    return JSON.parse(quoted);
}
class ParanoidRpc {
    url;
    timeoutMs;
    id = 0;
    constructor(url = exports.DEFAULT_RPC_URL, timeoutMs = 30_000) {
        this.url = url;
        this.timeoutMs = timeoutMs;
        assertLoopback(url);
    }
    async call(method, params = []) {
        const body = stringifyWithBigInt({ jsonrpc: '2.0', id: ++this.id, method, params });
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        let text;
        try {
            const res = await fetch(this.url, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body,
                signal: controller.signal,
            });
            text = await res.text();
            if (!res.ok)
                throw new RpcError(`${method}: HTTP ${res.status} ${text.slice(0, 200)}`);
        }
        catch (e) {
            // An RPC timeout does NOT mean a payment failed. Always check before retrying.
            if (e?.name === 'AbortError') {
                throw new RpcError(`${method} timed out after ${this.timeoutMs}ms. This does NOT mean it failed: ` +
                    `check the chain before sending it again.`);
            }
            throw e;
        }
        finally {
            clearTimeout(timer);
        }
        const parsed = parseJsonBigIntSafe(text);
        if (parsed.error)
            throw new RpcError(`${method}: ${parsed.error.message}`, parsed.error.code, parsed.error.data);
        return parsed.result;
    }
    getContractProtocol() {
        return this.call('paranoid_getContractProtocol', []);
    }
    /** Builds and validates terms. Broadcasts nothing and costs nothing. Keep the opening. */
    createObject(definition) {
        return this.call('paranoid_createObject', [definition]);
    }
    // async so a bad limit surfaces as a rejection like every other failure here, rather
    // than as a synchronous throw that an awaiting caller would not catch the same way.
    async getObjectInstances(openingHex, fromSlot = 0, limit = 64) {
        if (limit < 1 || limit > 256)
            throw new RpcError('limit must be 1..256');
        return this.call('paranoid_getObjectInstances', [openingHex, fromSlot, limit]);
    }
    getObjectStatus(openingHex, slotIndex) {
        return this.call('paranoid_getObjectStatus', [openingHex, slotIndex]);
    }
    previewObjectCall(request) {
        return this.call('paranoid_previewObjectCall', [request]);
    }
    walletCallObject(request) {
        return this.call('paranoid_walletCallObject', [request]);
    }
    walletFundObject(openingHex, amountMicronoid, feeMicronoid, expectedSender) {
        const params = [openingHex, amountMicronoid, feeMicronoid];
        if (expectedSender)
            params.push(expectedSender);
        return this.call('paranoid_walletFundObject', params);
    }
}
exports.ParanoidRpc = ParanoidRpc;
/** A close call, built so the shape cannot be got wrong at the call site. */
function buildCloseRequest(input) {
    return {
        opening_hex: input.openingHex,
        slot_index: input.slotIndex,
        creation_id: input.creationId,
        terminal: true,
        payout: null,
        fee_micronoid: (input.feeMicronoid ?? 0n).toString(),
    };
}
