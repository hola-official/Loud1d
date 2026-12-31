import type { BuildRequest, LockDays, StoredPledge } from '@loud1d/core';

/** Everything the server needs to persist. Implemented in memory and in PostgreSQL. */
export interface Loud1dStore {
  /* pledges — also satisfies core's PledgeStore */
  save(pledge: StoredPledge): Promise<void>;
  load(address: string): Promise<StoredPledge | null>;
  nextUniqueOffset(owner: string, requestId: string, lockDays: LockDays): Promise<bigint>;
  pledgesFor(requestId: string): Promise<StoredPledge[]>;
  allPledges(): Promise<StoredPledge[]>;

  /* requests */
  saveRequest(request: BuildRequest): Promise<void>;
  loadRequest(id: string): Promise<BuildRequest | null>;
  allRequests(): Promise<BuildRequest[]>;
}

export const STORE = Symbol('Loud1dStore');
