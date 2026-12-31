/**
 * Your wallet address, typed in. There is no connect button and no extension.
 *
 * Loud1d never asks for a secret, a seed phrase or a key, and never will. An address is
 * public information; it is all this app needs to show you your own pledges. It proves
 * nothing on its own, which is exactly why writes are refused until signing exists.
 */
export function WalletBar({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="panel">
      <h2>Your wallet address</h2>
      <p style={{ margin: '0 0 2px' }}>
        Paste your <code>o1…</code> address. Loud1d never asks for your seed phrase, your master
        secret or any key, and it cannot move your NOID.
      </p>
      <label htmlFor="wallet">Address</label>
      <input
        id="wallet"
        className="mono"
        placeholder="o1…"
        spellCheck={false}
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value.trim())}
      />
      <div className="hint">
        Stored in this browser only, so the list can show which pledges are yours. It is not a login.
      </div>
    </div>
  );
}
