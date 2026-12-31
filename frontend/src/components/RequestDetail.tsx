import { useState } from 'react';
import { ApiError, api, type RankedRequest } from '../api';
import { PledgeFlow } from './PledgeFlow';
import { UnprovenWalletNotice } from './Banners';

export function RequestDetail({
  request, wallet, onBack, onChanged, onPledged,
}: {
  request: RankedRequest;
  wallet: string;
  onBack: () => void;
  onChanged: () => void;
  onPledged: (address: string) => void;
}) {
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(fn: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await fn(); onChanged(); }
    catch (e) { setError(e instanceof ApiError ? e : new ApiError(0, String(e))); }
    finally { setBusy(false); }
  }

  const iAmTheBuilder = wallet && request.claimedBy?.toLowerCase() === wallet.toLowerCase();

  return (
    <>
      <button className="quiet" onClick={onBack} style={{ marginBottom: 14 }}>← All requests</button>

      <div className="panel">
        <div className="meta" style={{ marginBottom: 8 }}>
          <span className={`pill ${request.status}`}>{request.status}</span>
          {request.isExample && <span className="pill example">example</span>}
        </div>
        <h2 style={{ fontSize: 20 }}>{request.title}</h2>

        <dl className="facts">
          <dt>Locked behind it</dt><dd>{request.lockedNoid} NOID</dd>
          <dt>Supporters</dt><dd>{request.supporters}</dd>
          <dt>Largest wallet's share</dt><dd>{request.topSupporterShare}</dd>
          <dt>Weight</dt><dd title="locked amount x lock length in days">{request.weight}</dd>
        </dl>
        <div className="hint">
          Both numbers are shown so a rank can be checked rather than trusted. One person can
          use several wallets, so a high supporter count is not proof of broad support.
        </div>

        {request.claimedBy && (
          <p style={{ marginTop: 12 }}>
            Being built by <span className="mono">{request.claimedBy}</span>
          </p>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          {request.status === 'wanted' && wallet && (
            <button className="quiet" disabled={busy} onClick={() => act(() => api.claim(request.id, wallet))}>
              I will build this
            </button>
          )}
          {iAmTheBuilder && request.status === 'building' && (
            <>
              <button className="quiet" disabled={busy} onClick={() => act(() => api.setStatus(request.id, 'shipped', wallet))}>
                I shipped it
              </button>
              <button className="quiet" disabled={busy} onClick={() => act(() => api.setStatus(request.id, 'wanted', wallet))}>
                Give it back
              </button>
            </>
          )}
        </div>

        {error?.isUnprovenWallet && <UnprovenWalletNotice />}
        {error && !error.isUnprovenWallet && <div className="error">{error.message}</div>}
      </div>

      {request.status !== 'shipped' ? (
        <PledgeFlow requestId={request.id} wallet={wallet} onPledged={onPledged} />
      ) : (
        <div className="panel">
          <h2>Already shipped</h2>
          <p style={{ margin: 0 }}>
            This one is done, so there is nothing left to signal. Existing pledges still unlock
            as agreed and their owners still close them.
          </p>
        </div>
      )}
    </>
  );
}
