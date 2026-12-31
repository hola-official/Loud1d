/**
 * The Loud1d server is the only thing this app talks to. It is also the only thing that
 * talks to the node, which stays on loopback.
 *
 * Nothing here ever asks for, holds or sends a wallet secret. A pledge is funded from the
 * holder's own wallet, outside this app entirely.
 */

const BASE = import.meta.env.VITE_API_BASE ?? '/api';

export type Health = {
  node: { reachable: boolean; tipHeight?: string; contractsActive?: boolean; runtimeAvailable?: boolean; error?: string };
  store: string;
  walletProof: 'unimplemented' | 'insecure-development';
  ready: boolean;
  knownGaps: string[];
};

export type RankedRequest = {
  id: string;
  title: string;
  status: 'wanted' | 'building' | 'shipped';
  claimedBy: string | null;
  isExample: boolean;
  lockedNoid: string;
  supporters: number;
  weight: string;
  topSupporterShare: string;
};

export type RequestList = { rankedBy: 'weight' | 'supporters'; requests: RankedRequest[]; note: string };

export type PreparedPledge = {
  fundThisAddress: string;
  sendExactly: string;
  unlockHeight: string;
  maxFeeNoid: string;
  warning: string;
};

export type PledgeView = {
  address: string;
  requestId: string;
  owner: string;
  state: 'waiting_for_funds' | 'confirming' | 'locked' | 'unlockable' | 'closed' | 'expired';
  amountNoid: string | null;
  unlockHeight: string;
};

export type CloseInstructions = {
  state: PledgeView['state'];
  canCloseNow: boolean;
  openingHex: string;
  slotIndex: number;
  creationId: string | null;
  unlockHeight: string;
  tipHeight: string;
  note: string;
};

/** A refusal the server meant, as opposed to a network failure. */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
  /** True when the server refused because wallet ownership cannot be proven. */
  get isUnprovenWallet() {
    return this.status === 403 && /ownership is not proven/i.test(this.message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, 'Could not reach the Loud1d server. Is it running?');
  }

  const text = await response.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : {}; } catch { body = { message: text }; }

  if (!response.ok) {
    const message = (body as { message?: string }).message ?? `request failed (${response.status})`;
    throw new ApiError(response.status, message);
  }
  return body as T;
}

export const api = {
  health: () => call<Health>('/health'),
  requests: (by: 'weight' | 'supporters') => call<RequestList>(`/requests?by=${by}`),
  postRequest: (body: { title: string; body: string; author: string }) =>
    call<{ id: string; status: string }>('/requests', { method: 'POST', body: JSON.stringify(body) }),
  claim: (id: string, builder: string) =>
    call<{ id: string; status: string }>(`/requests/${id}/claim`, { method: 'POST', body: JSON.stringify({ builder }) }),
  setStatus: (id: string, status: string, claimant: string) =>
    call<{ id: string; status: string }>(`/requests/${id}/status`, { method: 'POST', body: JSON.stringify({ status, claimant }) }),
  preparePledge: (body: { requestId: string; owner: string; lockDays: number; amountNoid: string }) =>
    call<PreparedPledge>('/pledges/prepare', { method: 'POST', body: JSON.stringify(body) }),
  pledge: (address: string) => call<PledgeView>(`/pledges/${address}`),
  closeInstructions: (address: string, claimant: string) =>
    call<CloseInstructions>(`/pledges/${address}/close-instructions`, { method: 'POST', body: JSON.stringify({ claimant }) }),
};

/* ---- formatting that must not lie ------------------------------------------------- */

export const LOCK_CHOICES = [1, 7, 30] as const;
export type LockChoice = (typeof LOCK_CHOICES)[number];

/**
 * Locks are counted in blocks, not time. A 30-second target is not a guarantee, so every
 * duration is shown as "about".
 */
export function describeLock(days: LockChoice): string {
  const blocks = days * 2_880;
  return `about ${days} day${days === 1 ? '' : 's'} (${blocks.toLocaleString()} blocks)`;
}

export function describeState(state: PledgeView['state']): { label: string; hint: string } {
  switch (state) {
    case 'waiting_for_funds':
      return { label: 'Waiting for your NOID', hint: 'Nothing has arrived at this address yet.' };
    case 'confirming':
      return { label: 'Confirming', hint: 'Seen on chain. It needs 18 blocks before it is final, because a reorg could still undo it.' };
    case 'locked':
      return { label: 'Locked', hint: 'Counting towards the ranking. Nobody can spend it, not even you, until it unlocks.' };
    case 'unlockable':
      return { label: 'Ready to take back', hint: 'Close it from your own wallet. Nothing returns automatically.' };
    case 'closed':
      return { label: 'Closed', hint: 'You have taken this back. It no longer counts towards the ranking.' };
    case 'expired':
      return { label: 'Expired', hint: 'The funding window passed without payment. These terms are no longer being watched.' };
  }
}
