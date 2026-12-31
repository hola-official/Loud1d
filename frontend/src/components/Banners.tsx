import type { Health } from '../api';

/**
 * What is not working, said plainly at the top of the page.
 *
 * The working rules forbid showing fake locks or fake supporters, and the README has to
 * stay honest. The same applies here: if writes are refused because wallet proof is not
 * implemented, the app says so before anyone fills in a form.
 */
export function HealthBanner({ health }: { health: Health | null }) {
  if (!health) return null;

  const problems: { tone: 'bad' | 'warn'; text: string }[] = [];

  if (!health.node.reachable) {
    problems.push({
      tone: 'bad',
      text: `The Loud1d server cannot reach its Parano1d node${health.node.error ? `: ${health.node.error}` : ''}. ` +
        'Rankings and pledge states cannot be trusted while that is true.',
    });
  } else if (!health.node.contractsActive) {
    problems.push({ tone: 'bad', text: 'The node says contract spending is not active, so no vault can be made.' });
  }

  if (health.walletProof === 'unimplemented') {
    problems.push({
      tone: 'warn',
      text: 'Proving you own a wallet is not built yet, so posting, pledging and claiming are all refused. ' +
        'You can read everything here; you cannot change anything.',
    });
  } else if (health.walletProof === 'insecure-development') {
    problems.push({
      tone: 'bad',
      text: 'This server is running with wallet checks turned OFF. Anyone can act as anyone. ' +
        'It is a development setting and must never be used with a real wallet.',
    });
  }

  if (health.store.startsWith('in-memory')) {
    problems.push({
      tone: 'bad',
      text: 'The server is storing pledges in memory. A restart loses the opening for every pledge, ' +
        'and an opening cannot be recovered from the chain. Do not fund anything.',
    });
  }

  if (problems.length === 0) return null;

  return (
    <>
      {problems.map((p, i) => (
        <div className={`banner ${p.tone === 'bad' ? 'bad' : ''}`} key={i} role="status">
          {p.text}
        </div>
      ))}
    </>
  );
}

/** Shown when the server refuses a write because it cannot check who you are. */
export function UnprovenWalletNotice() {
  return (
    <div className="banner" role="alert">
      <h3>The server refused this, and it is right to</h3>
      Loud1d cannot yet check that you control the wallet you typed. Until that is built,
      anyone could claim to be anyone, so every write is refused rather than trusted.
      Nothing was saved and nothing was sent.
    </div>
  );
}
