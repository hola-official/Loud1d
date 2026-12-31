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

export const DEFAULT_RPC_URL = 'http://127.0.0.1:9601';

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
export function stringifyWithBigInt(value: unknown): string {
  const marks: string[] = [];
  const text = JSON.stringify(value, (_k, v) => {
    if (typeof v === 'bigint') {
      marks.push(v.toString());
      return `\u0000bigint:${marks.length - 1}\u0000`;
    }
    return v;
  });
  if (text === undefined) throw new RpcError('cannot serialise request');
  return text.replace(
    /"\\u0000bigint:(\d+)\\u0000"/g,
    (_m, i: string) => marks[Number(i)],
  );
}

export class RpcError extends Error {
  constructor(message: string, readonly code?: number, readonly data?: unknown) {
    super(message);
  }
}
export class NotLoopback extends Error {}

/** Refuse anything that is not this machine. */
export function assertLoopback(url: string): void {
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new NotLoopback(`not a URL: ${url}`); }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const ok = host === '127.0.0.1' || host === 'localhost' || host === '::1'
    || /^127\./.test(host);
  if (!ok) {
    throw new NotLoopback(
      `refusing to use ${url}: contract RPC grants owner scope and must never leave this machine`,
    );
  }
}

/**
 * Parse JSON leaving every number as a string, so a u64 is never rounded.
 * JSON.parse's reviver sees the already-lossy value, so the source text is rewritten
 * first: bare numbers become quoted strings.
 */
export function parseJsonBigIntSafe(text: string): unknown {
  const quoted = text.replace(
    /(:\s*)(-?\d{16,})(\s*[,}\]])/g,
    (_m, before: string, digits: string, after: string) => `${before}"${digits}"${after}`,
  );
  return JSON.parse(quoted);
}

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

export class ParanoidRpc {
  private id = 0;

  constructor(private readonly url: string = DEFAULT_RPC_URL, private readonly timeoutMs = 30_000) {
    assertLoopback(url);
  }

  private async call<T>(method: string, params: unknown[] = []): Promise<T> {
    const body = stringifyWithBigInt({ jsonrpc: '2.0', id: ++this.id, method, params });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let text: string;
    try {
      const res = await fetch(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: controller.signal,
      });
      text = await res.text();
      if (!res.ok) throw new RpcError(`${method}: HTTP ${res.status} ${text.slice(0, 200)}`);
    } catch (e) {
      // An RPC timeout does NOT mean a payment failed. Always check before retrying.
      if ((e as Error)?.name === 'AbortError') {
        throw new RpcError(
          `${method} timed out after ${this.timeoutMs}ms. This does NOT mean it failed: ` +
          `check the chain before sending it again.`,
        );
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }

    const parsed = parseJsonBigIntSafe(text) as { result?: T; error?: { code: number; message: string; data?: unknown } };
    if (parsed.error) throw new RpcError(`${method}: ${parsed.error.message}`, parsed.error.code, parsed.error.data);
    return parsed.result as T;
  }

  getContractProtocol() {
    return this.call<ObjectProtocolInfo>('paranoid_getContractProtocol', []);
  }
  /** Builds and validates terms. Broadcasts nothing and costs nothing. Keep the opening. */
  createObject(definition: unknown) {
    return this.call<ObjectInfo>('paranoid_createObject', [definition]);
  }
  // async so a bad limit surfaces as a rejection like every other failure here, rather
  // than as a synchronous throw that an awaiting caller would not catch the same way.
  async getObjectInstances(openingHex: string, fromSlot = 0, limit = 64) {
    if (limit < 1 || limit > 256) throw new RpcError('limit must be 1..256');
    return this.call<ObjectInstances>('paranoid_getObjectInstances', [openingHex, fromSlot, limit]);
  }
  getObjectStatus(openingHex: string, slotIndex: number) {
    return this.call<ObjectStatus>('paranoid_getObjectStatus', [openingHex, slotIndex]);
  }
  previewObjectCall(request: ObjectCallRequest) {
    return this.call<unknown>('paranoid_previewObjectCall', [request]);
  }
  walletCallObject(request: ObjectCallRequest) {
    return this.call<unknown>('paranoid_walletCallObject', [request]);
  }
  walletFundObject(openingHex: string, amountMicronoid: string, feeMicronoid: string, expectedSender?: string) {
    const params: unknown[] = [openingHex, amountMicronoid, feeMicronoid];
    if (expectedSender) params.push(expectedSender);
    return this.call<unknown>('paranoid_walletFundObject', params);
  }
}

/** A close call, built so the shape cannot be got wrong at the call site. */
export function buildCloseRequest(input: {
  openingHex: string;
  slotIndex: number;
  creationId: string;
  /** 0 asks for the current required minimum, still capped by the terms' ceiling. */
  feeMicronoid?: bigint;
}): ObjectCallRequest {
  return {
    opening_hex: input.openingHex,
    slot_index: input.slotIndex,
    creation_id: input.creationId,
    terminal: true,
    payout: null,
    fee_micronoid: (input.feeMicronoid ?? 0n).toString(),
  };
}
