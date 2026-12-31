import { useState } from 'react';
import { ApiError, api, describeState, type CloseInstructions, type PledgeView } from '../api';

/**
 * Pledges this browser knows about.
 *
 * The server is the authority on state, and it only believes its own node. This list
 * holds addresses, which are public, so that a holder can find their vaults again. It
 * never holds an opening or a secret.
 */
export function MyPledges({ addresses, wallet }: { addresses: string[]; wallet: string }) {
  if (addresses.length === 0) {
    return (
      <div className="empty">
        No pledges from this browser yet.
        <div className="hint" style={{ marginTop: 8 }}>
          Pledges you made elsewhere will not appear here. That is a gap, not a feature:
          finding every vault for a wallet needs the opening, which only the server holds.
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="banner" style={{ marginBottom: 14 }}>
        Each payment makes its own vault, so closing them is one call each, not one button
        for all of them.
      </div>
      {addresses.map((a) => <PledgeCard key={a} address={a} wallet={wallet} />)}
    </>
  );
}

function PledgeCard({ address, wallet }: { address: string; wallet: string }) {
  const [view, setView] = useState<PledgeView | null>(null);
  const [instructions, setInstructions] = useState<CloseInstructions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true); setError(null);
    try { setView(await api.pledge(address)); }
    catch (e) { setError(e instanceof ApiError ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  async function howToClose() {
    setBusy(true); setError(null);
    try { setInstructions(await api.closeInstructions(address, wallet)); }
    catch (e) { setError(e instanceof ApiError ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  const described = view ? describeState(view.state) : null;

  return (
    <div className="panel">
      <div className="mono" style={{ color: 'var(--ink-dim)' }}>{address}</div>

      {described && (
        <>
          <h2 style={{ marginTop: 10, marginBottom: 4 }}>{described.label}</h2>
          <p style={{ margin: 0 }}>{described.hint}</p>
          <dl className="facts">
            <dt>Amount on chain</dt>
            <dd>{view?.amountNoid ? `${view.amountNoid} NOID` : 'nothing seen yet'}</dd>
            <dt>Unlocks at block</dt>
            <dd>{Number(view?.unlockHeight ?? 0).toLocaleString()}</dd>
          </dl>
        </>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button className="quiet" disabled={busy} onClick={refresh}>
          {busy ? 'Checking…' : view ? 'Check again' : 'Check the chain'}
        </button>
        {view && (view.state === 'unlockable' || view.state === 'locked') && (
          <button className="quiet" disabled={busy} onClick={howToClose}>How do I close it?</button>
        )}
      </div>

      {instructions && (
        <div className="banner ok" style={{ marginTop: 14 }}>
          <h3>{instructions.canCloseNow ? 'Ready to close' : 'Not yet — still locked'}</h3>
          <p style={{ margin: '0 0 8px', color: 'var(--ink-dim)' }}>{instructions.note}</p>
          <dl className="facts">
            <dt>Slot</dt><dd>{instructions.slotIndex}</dd>
            <dt>Creation id</dt><dd className="mono">{instructions.creationId ?? 'not seen yet'}</dd>
            <dt>Unlock height</dt><dd>{Number(instructions.unlockHeight).toLocaleString()}</dd>
            <dt>Chain tip</dt><dd>{Number(instructions.tipHeight).toLocaleString()}</dd>
          </dl>
          {instructions.canCloseNow && (
            <div className="addr" style={{ marginTop: 10 }}>
              parano1d-cli contract call vault.json {instructions.slotIndex} {instructions.creationId ?? '<creation-id>'} --close --preview
            </div>
          )}
        </div>
      )}

      {error && <div className="error">{error}</div>}
    </div>
  );
}
