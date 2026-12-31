import { Injectable, Logger } from '@nestjs/common';
import type { BuildRequest, LockDays, StoredPledge } from '@loud1d/core';
import type { Loud1dStore } from './store';

/**
 * Development store. Everything is lost on restart, including `opening_hex`, which cannot
 * be recovered from the chain — so this must never hold a funded pledge.
 */
@Injectable()
export class MemoryStore implements Loud1dStore {
  private readonly log = new Logger(MemoryStore.name);
  private readonly pledges = new Map<string, StoredPledge>();
  private readonly requests = new Map<string, BuildRequest>();
  private readonly offsets = new Map<string, bigint>();

  constructor() {
    this.log.warn(
      'Using the in-memory store. Pledges and their openings are LOST on restart, and an ' +
      'opening cannot be recovered from the chain. Set DATABASE_URL before funding anything.',
    );
  }

  async save(pledge: StoredPledge) { this.pledges.set(pledge.address, pledge); }
  async load(address: string) { return this.pledges.get(address) ?? null; }
  async allPledges() { return [...this.pledges.values()]; }
  async pledgesFor(requestId: string) {
    return [...this.pledges.values()].filter((p) => p.requestId === requestId);
  }

  async nextUniqueOffset(owner: string, requestId: string, _lockDays: LockDays) {
    // Unique per request, so two pledges on one request can never collide onto one vault.
    const next = (this.offsets.get(requestId) ?? 0n) + 1n;
    this.offsets.set(requestId, next);
    void owner;
    return next;
  }

  async saveRequest(request: BuildRequest) { this.requests.set(request.id, request); }
  async loadRequest(id: string) { return this.requests.get(id) ?? null; }
  async allRequests() { return [...this.requests.values()]; }
}
