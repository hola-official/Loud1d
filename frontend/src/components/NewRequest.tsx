import { useState } from 'react';
import { ApiError, api } from '../api';
import { UnprovenWalletNotice } from './Banners';

export function NewRequest({ wallet, onPosted }: { wallet: string; onPosted: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function post() {
    setBusy(true); setError(null);
    try {
      await api.postRequest({ title, body, author: wallet });
      setTitle(''); setBody('');
      onPosted();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel">
      <h2>Ask for something to be built</h2>
      <p>
        Anyone can post. Requests live on the Loud1d server, <strong>not on chain</strong> —
        only the pledges are on chain.
      </p>

      <label htmlFor="title">What do you want built?</label>
      <input
        id="title" value={title} maxLength={120}
        placeholder="A block explorer that works on a phone"
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="hint">{title.length}/120</div>

      <label htmlFor="body">Why, and what would make it good?</label>
      <textarea id="body" value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} />

      <button className="primary" disabled={busy || !title.trim() || !wallet} onClick={post}>
        {busy ? 'Posting…' : 'Post it'}
      </button>
      {!wallet && <div className="hint">Enter your wallet address first.</div>}

      {error?.isUnprovenWallet && <UnprovenWalletNotice />}
      {error && !error.isUnprovenWallet && <div className="error">{error.message}</div>}
    </div>
  );
}
