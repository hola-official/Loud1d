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
export declare const DEFAULT_RPC_URL = "http://127.0.0.1:9601";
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
export declare function stringifyWithBigInt(value: unknown): string;
export declare class RpcError extends Error {
    readonly code?: number | undefined;
    readonly data?: unknown | undefined;
    constructor(message: string, code?: number | undefined, data?: unknown | undefined);
}
export declare class NotLoopback extends Error {
}
/** Refuse anything that is not this machine. */
export declare function assertLoopback(url: string): void;
/**
 * Parse JSON leaving every number as a string, so a u64 is never rounded.
 * JSON.parse's reviver sees the already-lossy value, so the source text is rewritten
 * first: bare numbers become quoted strings.
 */
export declare function parseJsonBigIntSafe(text: string): unknown;
export type ObjectInfo = {
    address: string;
    opening_hex: string;
    abi_version?: string | number;
    code_id?: string;
    max_fee_micronoid?: string;
    deadline_height?: string;
    [k: string]: unknown;
};
export type SlotInfo = {
    slot_index: number;
    value: string;
    creation_id: string;
    owner: string;
    empty: boolean;
};
export type ObjectInstances = {
    address: string;
    height: string;
    tip_hash: string;
    slots: SlotInfo[];
    next_slot: number;
};
export type ObjectStatus = {
    object: ObjectInfo;
    slot: SlotInfo;
    matches_opening: boolean;
    tip_height: string;
    next_call_height: string;
    active_authority?: string;
};
export type ObjectProtocolInfo = {
    runtime_available?: boolean;
    [k: string]: unknown;
};
/** A close: terminal with no payout, per the docs. */
export type ObjectCallRequest = {
    opening_hex: string;
    slot_index: number;
    creation_id: string;
    terminal: boolean;
    payout: null | string;
    fee_micronoid: string;
    expected_txid?: string;
    expected_call_height?: string;
    expected_authority?: string;
    expected_recovery?: string;
};
export declare class ParanoidRpc {
    private readonly url;
    private readonly timeoutMs;
    private id;
    constructor(url?: string, timeoutMs?: number);
    private call;
    getContractProtocol(): Promise<ObjectProtocolInfo>;
    /** Builds and validates terms. Broadcasts nothing and costs nothing. Keep the opening. */
    createObject(definition: unknown): Promise<ObjectInfo>;
    getObjectInstances(openingHex: string, fromSlot?: number, limit?: number): Promise<ObjectInstances>;
    getObjectStatus(openingHex: string, slotIndex: number): Promise<ObjectStatus>;
    previewObjectCall(request: ObjectCallRequest): Promise<unknown>;
    walletCallObject(request: ObjectCallRequest): Promise<unknown>;
    walletFundObject(openingHex: string, amountMicronoid: string, feeMicronoid: string, expectedSender?: string): Promise<unknown>;
}
/** A close call, built so the shape cannot be got wrong at the call site. */
export declare function buildCloseRequest(input: {
    openingHex: string;
    slotIndex: number;
    creationId: string;
    /** 0 asks for the current required minimum, still capped by the terms' ceiling. */
    feeMicronoid?: bigint;
}): ObjectCallRequest;
