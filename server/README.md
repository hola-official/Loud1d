# Loud1d server

NestJS + PostgreSQL. Holds requests, claims and pledge bookkeeping; reaches the Parano1d
node on loopback only.

**Run against the live node:** `pnpm build && node dist/main.js`

## What it does and does not do

- It **never holds anyone's NOID**. A pledge is a vault owned by the holder's own wallet.
  `/pledges/:address/close-instructions` hands back what the holder needs; only their
  wallet can close it.
- It **never trusts a caller** for an amount, owner, height or status. `createObject`
  builds the terms here and the node is asked what really happened. One test pins this by
  having a caller claim 10 NOID while the node reports 9,999, and asserting the node wins.
- Requests, claims and statuses live **here, not on chain**, and the API says so in its
  own responses.

## Honest state

Run `GET /health` — it reports its own gaps rather than claiming to be ready:

| Part | State |
|---|---|
| Request posting, claims, status rules | **run against the live node over HTTP** |
| Pledge preparation, uniqueness, guards | **run against the live node over HTTP** |
| Ranking by weight and by supporters | **run**, returns 0 for unfunded pledges, correctly |
| Wallet ownership proof | **not implemented** — every write is refused |
| PostgreSQL store | written and migrates; **never run**, no credentials |
| In-memory store | **run** — loses openings on restart, warns loudly |

### Wallet proof is refused, not faked

Parano1d's message-signing method is still unsettled, so `WalletProofService.verify()`
returns **false** and every write is refused with `403`. Inventing a scheme would be worse
than having none, because it would look finished.

`LOUD1D_TRUST_UNSIGNED_WALLETS=yes-i-know-this-is-insecure` bypasses it for development.
It lets **any caller act as any wallet**, logs a warning on every startup, and must never
be set anywhere real.

### The in-memory store will lose money

`opening_hex` cannot be recovered from the chain. Without it a funded pledge cannot even
be found. The in-memory store loses it on restart, so set `DATABASE_URL` before anything
is funded. The server warns about this on startup and in `/health`.

## Proven over HTTP against mainnet

With the development flag set, against the node synced to height 445,122:

- A pledge of 0.5 NOID is **refused**: "the closing fee comes out of the vault, so it may
  return nothing". That guard is the one Graphify found had no caller.
- Two identical pledges on one request get **different addresses**, fee ceilings
  `1.000003` and `1.000004` NOID — uniqueness only ever adds **above** the 1 NOID floor.
- An author **cannot** ship work claimed by somebody else (`403`).
- A prepared but unfunded pledge counts as **0** in the ranking.

## Endpoints

| Method | Path | |
|---|---|---|
| GET | `/health` | what works, and what does not |
| GET | `/requests?by=weight\|supporters` | the ranked list, both numbers always shown |
| POST | `/requests` | post one |
| POST | `/requests/:id/claim` | a builder takes it |
| POST | `/requests/:id/status` | claimer only |
| POST | `/requests/:id/edit` | author only, and only while `wanted` |
| POST | `/pledges/prepare` | where to send NOID. Broadcasts nothing |
| GET | `/pledges/:address` | what the node says about it |
| POST | `/pledges/:address/close-instructions` | owner only |

## Configuration

See `.env.example`. `PARANOID_RPC_URL` must stay on loopback: contract RPC carries local
owner scope, and `assertLoopback` in core refuses anything else.
