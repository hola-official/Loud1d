import { useState } from 'react';
import {
  ApiError, LOCK_CHOICES, api, describeLock,
  type LockChoice, type PreparedPledge,
} from '../api';
import { UnprovenWalletNotice } from './Banners';

/**
 * Lock NOID behind a request.
 *
 * Loud1d never takes custody. All this does is work out a vault address owned by the
 * holder's own wallet and tell them to fund it themselves. Nothing is broadcast here.
 */
export function PledgeFlow({ requestId, wallet, onPledged }: {
  requestId: string;
  wallet: string;
  /** Told the vault address, so the holder can find this pledge again later. */
  onPledged: (address: string) => void;
}) {
  const [lockDays, setLockDays] = useState<LockChoice>(7);
  const [amount, setAmount] = useState('10');
  const [prepared, setPrepared] = useState<PreparedPledge | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function prepare() {
    setBusy(true); setError(null); setPrepared(null);
    try {
      const result = await api.preparePledge({ requestId, owner: wallet, lockDays, amountNoid: amount });
      setPrepared(result);
      // Remember it before showing the address: if the holder funds it and this browser
      // never recorded it, they have to come back through the request to find it again.
      onPledged(result.fundThisAddress);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      setBusy(false);
    }
  }

  if (prepared) return <FundingInstructions prepared={prepared} onBack={() => setPrepared(null)} />;

  return (
    <div className="panel">
      <h2>Lock NOID behind this</h2>
      <p>
        Your NOID goes into a vault that <strong>you</strong> own. Loud1d never holds it and
        cannot move it. When the lock ends you close the vault yourself and take it back,
        minus network fees.
      </p>

      <label htmlFor="amount">How much, in NOID</label>
      <input
        id="amount" inputMode="decimal" value={amount}
        onChange={(e) => setAmount(e.target.value.trim())}
      />
      <div className="hint">
        The closing fee comes out of the vault, so a very small pledge can return nothing.
        The server refuses anything under 4 NOID for that reason.
      </div>

      <label htmlFor="lock">For how long</label>
      <select id="lock" value={lockDays} onChange={(e) => setLockDays(Number(e.target.value) as LockChoice)}>
        {LOCK_CHOICES.map((d) => (
          <option key={d} value={d}>{describeLock(d)}</option>
        ))}
      </select>
      <div className="hint">
        Longer locks count for more. Locks are measured in blocks, not time, so the length is
        approximate — and <strong>nobody can spend it before it unlocks, including you</strong>.
      </div>

      <button className="primary" disabled={busy || !wallet || !amount} onClick={prepare}>
        {busy ? 'Asking the node…' : 'Work out my vault address'}
      </button>
      {!wallet && <div className="hint">Enter your wallet address first.</div>}

      {error?.isUnprovenWallet && <UnprovenWalletNotice />}
      {error && !error.isUnprovenWallet && <div className="error">{error.message}</div>}
    </div>
  );
}

function FundingInstructions({ prepared, onBack }: { prepared: PreparedPledge; onBack: () => void }) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="panel">
      <h2>Send exactly {prepared.sendExactly} NOID to this address</h2>

      <div className="addr">{prepared.fundThisAddress}</div>
      <button
        className="quiet"
        style={{ marginTop: 10 }}
        onClick={() => {
          void navigator.clipboard?.writeText(prepared.fundThisAddress).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          });
        }}
      >
        {copied ? 'Copied' : 'Copy address'}
      </button>

      <div className="banner bad" style={{ marginTop: 14 }}>
        <h3>Send from the wallet you named as the owner</h3>
        {prepared.warning}
      </div>

      <dl className="facts">
        <dt>Unlocks at block</dt><dd>{Number(prepared.unlockHeight).toLocaleString()}</dd>
        <dt>Closing fee ceiling</dt><dd>{prepared.maxFeeNoid} NOID</dd>
      </dl>

      <h3 style={{ marginTop: 18, fontSize: 15 }}>How to send it</h3>
      <p style={{ marginTop: 4 }}>
        Fund it from the Parano1d desktop app (Contracts, <kbd>F7</kbd>) or the CLI. The
        web wallet is <strong>not documented as supporting this</strong>, so we do not tell
        you it works.
      </p>
      <div className="addr" style={{ marginTop: 8 }}>
        parano1d-cli contract fund vault.json {prepared.sendExactly}
      </div>

      <div className="banner" style={{ marginTop: 14 }}>
        <h3>Two things that surprise people</h3>
        <ul>
          <li>
            <strong>Nothing comes back on its own.</strong> At the unlock height you have to
            close the vault yourself. We will show it as ready, but we cannot do it for you.
          </li>
          <li>
            <strong>Each payment is its own vault.</strong> If you send twice, you will have
            two to close, each with its own fee.
          </li>
        </ul>
      </div>

      <button className="quiet" style={{ marginTop: 14 }} onClick={onBack}>Back</button>
    </div>
  );
}
