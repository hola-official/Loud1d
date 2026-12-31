# Loud1d frontend

React + TypeScript + Vite. Talks only to the Loud1d server, which is the only thing that
reaches the node.

```sh
pnpm install
pnpm dev          # proxies /api to http://127.0.0.1:3000
pnpm build        # 163 kB, 52 kB gzipped
```

Set `VITE_API_BASE` if the server is somewhere other than the dev proxy.

## Honest state

| Part | State |
|---|---|
| Typecheck and production build | **clean** |
| Ranked list, both rankings | written |
| Post a request, claim, ship, hand back | written |
| Pledge flow and funding instructions | written |
| Pledge states and close instructions | written |
| Mounts and renders against the live stack | **verified**, `pnpm test:render` |
| Field names match what the server sends | **verified**, `pnpm test:contract` |
| Runs in a real browser, desktop and phone | **verified**, `node test/browser-check.mjs` |

### What has and has not been proven

Run against the real stack — browser code to the preview proxy to the Loud1d server to a
Parano1d node synced to height 445,198:

- **It mounts and renders without throwing**, which a typecheck cannot tell you. 10/10
  checks, including that the honesty banners actually appear: the unproven-wallet refusal,
  the in-memory store warning, and "requests live on the server, not on chain".
- **Every field the UI reads is really sent.** Six response types compared against the
  frontend's own declarations. This is the failure a typecheck cannot catch, because the
  types describe what the frontend *believes* and nothing checks that belief — a renamed
  field would compile on both sides and render blank.
- A 30-day lock resolved to height **531,634**, which is 445,198 + 86,400 + 36 blocks of
  reorg headroom. Correct.

It has since been opened in a real headless Chromium at 1280x900 and 390x844. Both render
with no uncaught errors, and the screenshots were looked at.

That found a bug the jsdom pass could not: the two "Rank by" buttons were visually
identical, because `aria-current` was set for screen readers but nothing styled it. The
sort order therefore looked arbitrary — you could not tell which ranking was active. The
chosen one is now filled in.

Still **not** proven: nobody has clicked through a real pledge, and it has never been
opened on a physical phone over mobile data.

## What it refuses to do

- **No connect button, no extension, no secret.** You paste your `o1…` address, which is
  public. Loud1d never asks for a seed phrase or a key and cannot move anyone's NOID. The
  address proves nothing by itself — which is exactly why the server refuses every write
  until signing exists.
- **No fake data.** An empty list says it is empty because it is real. There are no sample
  requests, no invented locks and no invented supporters. An example, if one is ever added,
  is labelled `example` by the server.
- **No promise that funding is easy.** The desktop app and the CLI are documented as able
  to fund a vault. The web wallet is not mentioned in Parano1d's docs, so the UI does not
  claim it works.

## Things the UI has to keep saying

These come from how the chain actually behaves, and leaving them out would mislead:

- **Nothing returns automatically.** A holder closes their own vault at the unlock height.
- **Each payment is its own vault**, so two payments mean two closes, each with its own fee.
- **The closing fee comes out of the vault**, so a tiny pledge can return nothing.
- **Nobody can spend before the unlock height, including the owner.**
- **Locks are blocks, not time**, so every duration reads "about".
- **The largest wallet's share is shown beside every request**, because one person can use
  several wallets and a supporter count alone would overstate support.
- When the server reports a gap — no wallet proof, an in-memory store, an unreachable node
  — it appears as a banner above everything else rather than being hidden.
