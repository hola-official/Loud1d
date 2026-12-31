import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, api, type Health, type RankedRequest } from './api';
import { HealthBanner } from './components/Banners';
import { WalletBar } from './components/WalletBar';
import { RequestRow } from './components/RequestRow';
import { RequestDetail } from './components/RequestDetail';
import { NewRequest } from './components/NewRequest';
import { MyPledges } from './components/MyPledges';

type Tab = 'list' | 'new' | 'mine';

/** Kept in this browser only: an address and the vaults this browser produced. */
function useLocalList(key: string) {
  const [items, setItems] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? '[]') as string[]; } catch { return []; }
  });
  const add = useCallback((value: string) => {
    setItems((current) => {
      if (current.includes(value)) return current;
      const next = [value, ...current];
      try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  }, [key]);
  return [items, add] as const;
}

export default function App() {
  const [tab, setTab] = useState<Tab>('list');
  const [by, setBy] = useState<'weight' | 'supporters'>('weight');
  const [requests, setRequests] = useState<RankedRequest[] | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const [wallet, setWallet] = useState(() => localStorage.getItem('loud1d.wallet') ?? '');
  const [myVaults, rememberVault] = useLocalList('loud1d.vaults');

  useEffect(() => {
    try { localStorage.setItem('loud1d.wallet', wallet); } catch { /* private mode */ }
  }, [wallet]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [list, h] = await Promise.all([api.requests(by), api.health()]);
      setRequests(list.requests);
      setHealth(h);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, [by]);

  useEffect(() => { void load(); }, [load]);

  const open = useMemo(
    () => requests?.find((r) => r.id === openId) ?? null,
    [requests, openId],
  );

  return (
    <div className="wrap">
      <header>
        <div className="masthead">
          <h1>Loud1d</h1>
          <span className="tag">Parano1d's most wanted list</span>
        </div>
        <p className="lede">
          Holders lock NOID behind what they want built. Builders pick it up. When the lock
          ends, holders get their coins back, minus network fees. Locked NOID is a signal,
          never a payment — builders are not paid from it, and Loud1d never holds it.
        </p>
      </header>

      <HealthBanner health={health} />
      <WalletBar value={wallet} onChange={setWallet} />

      <nav className="tabs">
        <button aria-current={tab === 'list' && !open} onClick={() => { setTab('list'); setOpenId(null); }}>
          Requests
        </button>
        <button aria-current={tab === 'new'} onClick={() => { setTab('new'); setOpenId(null); }}>
          Post a request
        </button>
        <button aria-current={tab === 'mine'} onClick={() => { setTab('mine'); setOpenId(null); }}>
          My pledges{myVaults.length > 0 ? ` (${myVaults.length})` : ''}
        </button>
      </nav>

      {error && <div className="banner bad">{error}</div>}

      {open ? (
        <RequestDetail
          request={open}
          wallet={wallet}
          onBack={() => setOpenId(null)}
          onChanged={() => void load()}
          onPledged={rememberVault}
        />
      ) : tab === 'new' ? (
        <NewRequest wallet={wallet} onPosted={() => { setTab('list'); void load(); }} />
      ) : tab === 'mine' ? (
        <MyPledges addresses={myVaults} wallet={wallet} />
      ) : (
        <>
          <div className="rank-controls">
            <span>Rank by</span>
            <button className="quiet" aria-current={by === 'weight'} onClick={() => setBy('weight')}>
              amount × days
            </button>
            <button className="quiet" aria-current={by === 'supporters'} onClick={() => setBy('supporters')}>
              number of wallets
            </button>
          </div>

          {requests === null ? (
            <div className="empty">Loading…</div>
          ) : requests.length === 0 ? (
            <div className="empty">
              Nothing has been requested yet.
              <div className="hint" style={{ marginTop: 8 }}>
                This list is empty because it is real. No sample requests, no made-up locks,
                no invented supporters.
              </div>
            </div>
          ) : (
            requests.map((r, i) => (
              <RequestRow key={r.id} request={r} place={i + 1} onOpen={() => setOpenId(r.id)} />
            ))
          )}
        </>
      )}

      <footer className="note">
        <p>
          <strong>Requests, claims and statuses are stored on the Loud1d server.</strong> Only
          the pledges are on chain. Each pledge is a vault owned by the holder's own wallet.
        </p>
        <p>
          Locked NOID cannot be used until the lock ends, and its price can change in the
          meantime. One person can use several wallets, so the supporter count can be inflated —
          the largest wallet's share is shown next to every request for that reason.
        </p>
        <p>
          Locking coins to rank things is not new: Hodlocker did it on BSV and TokenLog ranked
          backlogs by token holdings. Loud1d applies the idea to what gets built on Parano1d.
        </p>
        {health?.node.tipHeight && <p>Chain tip {Number(health.node.tipHeight).toLocaleString()}.</p>}
      </footer>
    </div>
  );
}
