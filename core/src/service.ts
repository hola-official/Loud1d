import { ParanoidRpc, type ObjectStatus } from './rpc.js';
import {
  assertPledgeWorthClosing, buildPledgeTerms, lockBlocks,
  type LockDays, type PledgeTerms,
} from './terms.js';
import {
  assertOwnedBy, pledgeState, readChainView,
  type PledgeState, type StoredPledge,
} from './pledge.js';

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

export class ContractsNotActive extends Error {}
export class RuntimeUnavailable extends Error {}

/** Something that can persist a pledge. The caller supplies it; core stores nothing. */
export type PledgeStore = {
  save(pledge: StoredPledge): Promise<void>;
  load(address: string): Promise<StoredPledge | null>;
  /** Must allocate a value unique per (owner, requestId, lockDays). */
  nextUniqueOffset(owner: string, requestId: string, lockDays: LockDays): Promise<bigint>;
};

export class PledgeService {
  constructor(private readonly rpc: ParanoidRpc, private readonly store: PledgeStore) {}

  /**
   * Build and persist the terms for a pledge, and return the address to fund.
   *
   * Nothing is broadcast and nothing is charged: `createObject` only validates terms.
   * The opening is saved before the address is handed out, because it cannot be
   * recovered from the chain — losing it loses the ability to find the vault at all.
   */
  async preparePledge(request: PledgeRequest): Promise<PreparedPledge> {
    const protocol = await this.rpc.getContractProtocol();

    if (protocol.runtime_available !== true) {
      throw new RuntimeUnavailable('the node reports the contract runtime is unavailable');
    }
    if ((protocol as { active_at_next_block?: boolean }).active_at_next_block !== true) {
      throw new ContractsNotActive(
        `contract spending is not active yet (activation height ` +
        `${(protocol as { activation_height?: unknown }).activation_height})`,
      );
    }

    const tipHeight = BigInt((protocol as { tip_height?: string }).tip_height ?? '0');
    const uniqueOffset = await this.store.nextUniqueOffset(
      request.owner, request.requestId, request.lockDays,
    );

    const terms = buildPledgeTerms({
      requestId: request.requestId,
      owner: request.owner,
      lockDays: request.lockDays,
      currentHeight: tipHeight,
      uniqueOffset,
    });

    // THE GUARD. The closing fee is taken out of the vault, so a pledge that cannot pay
    // its own fee returns nothing. Refuse before any money moves, never after.
    assertPledgeWorthClosing(request.intendedAmountMicronoid, terms.maxFeeMicronoid);

    const info = await this.rpc.createObject(terms.definition);

    const stored: StoredPledge = {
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
  async refresh(address: string): Promise<{ pledge: StoredPledge; state: PledgeState }> {
    const pledge = await this.store.load(address);
    if (!pledge) throw new Error(`no pledge stored for ${address}`);

    let status: ObjectStatus | null = null;
    try {
      status = await this.rpc.getObjectStatus(pledge.openingHex, pledge.slotIndex ?? 0);
    } catch {
      // An RPC failure is not evidence of anything. Report the state we already knew
      // rather than inventing a worse one.
      status = null;
    }
    const view = readChainView(status);
    const state = pledgeState(pledge, view);

    if (view.slot && view.matchesOpening) {
      const updated: StoredPledge = {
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
  async closeInstructions(address: string, claimant: string) {
    const pledge = await this.store.load(address);
    if (!pledge) throw new Error(`no pledge stored for ${address}`);

    const status = await this.rpc.getObjectStatus(pledge.openingHex, pledge.slotIndex ?? 0);
    const view = readChainView(status);
    assertOwnedBy(pledge, view, claimant);

    const state = pledgeState(pledge, view);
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

/** Blocks a lock of this length takes, for showing "about N days" in a UI. */
export { lockBlocks };
