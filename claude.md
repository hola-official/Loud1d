# Loud1d
 
Parano1d's most wanted list. Holders lock NOID behind what they want built. Builders pick it up. When the lock ends, holders take their NOID back, minus network fees.
 
Built solo by Muhammed (GitHub @hola-official, Lagos) for the **Parano1d BEYONDQUANTUM hackathon, Apps & Social track**.
Repo: https://github.com/hola-official/Loud1d
Project page: https://hackathon.parano1d.org/projects/loud1d-56375232 (status: Accepted)
 
## Status
 
**Dec 31, 2026 — node synced to mainnet. The free half of the vault test PASSES
against the real chain. `core/` written, 35 tests pass. Nothing has been spent.**
 
Node: Parano1d Core v2.1.0, synced to height 444,990 in about five minutes by snapshot.
Wallet `o143as87294yf8yl6ygze99sfsxwphs7kpldkmytn32al3flqqsgysq8ypv4`, balance **0 NOID**,
so the spending half of the test cannot run until that wallet holds some.
 
| Part | State |
|---|---|
| Vault facts checked against docs | **done**, see below |
| Parano1d node | **synced to mainnet, height 444,990** |
| Contract spending active? | **yes**, activation height 210,537 is long past |
| `core/` terms, RPC, pledges, ranking, claims | **written, 68 tests pass** |
| Server: requests, claims, ranking, pledges | **run against the live node over HTTP** |
| Wallet ownership proof | **not implemented** — every write is refused |
| PostgreSQL store | written and migrates; never run, no credentials |
| Vault test, free half | **PASSES on mainnet**, nothing broadcast |
| Vault test, spending half | **blocked**: wallet holds 0 NOID |
| Frontend | **mounts and renders against the live stack**; never seen in a browser |
 
Work done today (Dec 31) is before the Jan 1 start and **must be disclosed** in the
submission's "what was completed during the build period" field.
 
### What the docs confirm
 
Checked `/contracts/api`, `/contracts/templates`, `/contracts/lifecycle`, `/reference/rpc`,
`/reference/cli`, `/getting-started/core`, `/getting-started/wallet`. Everything the plan
claimed is right: the three `timelocked_vault` fields, the 30-second target and 2,880
blocks a day, the `paranoid_` prefix with positional params, local owner scope, nobody
spending before the unlock height, nothing returning automatically, and integer micronoid
on RPC against decimal NOID on the CLI.
 
Additions worth having:
 
- Finality is **18 blocks**, maximum reorg **17**. `core/` adds 36 blocks of headroom to
  every deadline so an unlock cannot be undone by a reorg.
- Block bodies are **pruned after 42 blocks**, so there is no full history to rebuild
  from. Save what matters the first time it is seen.
- `walletFundObject [opening_hex, amount, fee, expected_sender?]` exists and the plan's
  table missed it.
- A call request is `opening_hex`, `slot_index`, `creation_id`, `terminal`, `payout`,
  `fee_micronoid`. A close is `terminal: true` with `payout: null`.
- `fee_micronoid: 0` asks for the current required minimum, still capped by the terms.
- In `ObjectInfo` the definition's `unlock_height` surfaces as `deadline_height`.
- Normal wallet balance queries do **not** include contract-held outputs, so the UI must
  not expect a pledge to show in a wallet balance.
- `parano1d-cli` ships inside the Core archive with `parano1d`, from the project's GitHub
  releases. It is **not on npm**, and the GUI package does not include it.
 
### Confirmed on mainnet, for free
 
`node scripts/vault-test.mjs` against the synced node, with nothing broadcast and nothing
spent, because `createObject` neither charges nor broadcasts:
 
- **Contract spending is active.** `active_at_next_block: true`, `runtime_available:
  true`, activation height 210,537 against a tip of 445,033. Also
  `next_block_time_seconds` is now **30**, so the plan's 30-second target applies; before
  the fork it was 20.
- **`createObject` works** and returned a real address,
  `o1xvc99gh7cjn9dszzfexarcgxwd90mxan3lhujraj5kuetfw2qffq7hh872`.
- **`opening_hex` is 699 bytes**, exactly as the docs say. It cannot be recovered from the
  chain, so the database must keep it.
- **Identical terms give an identical address.** The design assumption behind the whole
  uniqueness scheme, now verified rather than inferred.
- **A one-micronoid change in the fee ceiling gives a different address.** So the scheme
  works, and separating pledges by fee ceiling is sound.
 
**`createObject` wants u64 as bare JSON numbers, not strings.** Sending strings fails with
`invalid type: string "20", expected u64` (code -32602). Responses still have to be read
with large numbers kept as strings, or JavaScript rounds anything past 2^53. `core/` now
handles both directions: bigint in, serialised as bare numbers with no float involved;
strings out, converted deliberately.
 
### Proven over HTTP, against the live node
 
The server was not called done until it had run. With the development wallet flag set,
against the node at height 445,122:
 
- A **0.5 NOID pledge is refused**: "the closing fee comes out of the vault, so it may
  return nothing". This is the guard Graphify showed had **no caller at all** — it existed
  in `terms.ts` and was reached only from its own test. `PledgeService` now puts every
  path that can lock a holder's NOID through it.
- **Two identical pledges on one request get different addresses**, fee ceilings
  `1.000003` and `1.000004` NOID. Uniqueness only ever adds **above** the 1 NOID floor,
  which is the invariant that stops a vault being locked forever.
- An **author cannot ship work another wallet claimed** (403). The person doing the work
  owns its status.
- A **prepared but unfunded pledge counts as 0** in the ranking.
 
**Wallet ownership proof is not implemented, and refuses rather than pretends.** Every
write returns 403. Parano1d's signing method is still unsettled, and a stand-in would look
finished when it is not. `LOUD1D_TRUST_UNSIGNED_WALLETS` bypasses it for development, says
in its own name that it is insecure, and warns on every startup.
 
**`lockDays` is stored per pledge.** An early version of the ranking assumed 7 days for
every pledge, which would have made every weight silently wrong.
 
### Three findings that change the plan
 
**1 — There is no testnet and no faucet. Mainnet is the only network.** So the vault
test spends real NOID, and by the working rules it needs Muhammed's go-ahead before it
runs. `scripts/vault-test.mjs` therefore splits itself: the free steps (protocol, terms,
determinism) run with nothing broadcast, and funding or closing needs `--spend <amount>`.
 
**2 — The uniqueness trick can lock a holder's NOID forever.** The plan said to "add a
small unique amount to `max_fee_micronoid`". That field is the fee ceiling for the
closing call, and the docs say "a ceiling below the required fee can prevent a call".
Terms cannot be changed after funding, so a ceiling set too low means the NOID never
comes back — the worst possible bug for a product that promises the opposite.
 
`core/src/terms.ts` fixes the shape: uniqueness is only ever added **above** a generous
floor, never by lowering a ceiling, and `terms.test.ts` asserts the invariant for every
lock length and offset.
 
The floor is **1 NOID**, matching the official wallet's own default — the Core release
notes say "Call fee limit (default 1 NOID) is a ceiling for future calls". An earlier
guess of 0.05 NOID was 20x too low.
 
A second trap from the same place: **the closing fee comes out of the vault**, so a pledge
worth less than its own fee returns nothing and the holder paid to learn that.
`MIN_PLEDGE_MICRONOID` is four times the ceiling, and `assertPledgeWorthClosing` must be
called before anyone funds anything.
 
**3 — Each deposit is its own instance, and each needs its own closing call and fee.**
Two payments to one opening create two instances. Since `owner` is part of the terms,
different holders already get different addresses, so this mainly means: one holder
pledging twice to the same request must close twice. The UI has to say that, and
"close everything" has to be a loop, not one button that silently does one.
 
Also: **keep `opening_hex`**. `walletGetObjectOpening` only restores terms the node
retained locally; it cannot recover them from a chain hash. If the database loses an
opening, that pledge cannot even be found. This is a durability requirement, not a
convenience.
 
## Hackathon rules (official rules v1.4)
 
| Date                                        | What                                     |
| ------------------------------------------- | ---------------------------------------- |
| Jan 1 to 14                                 | Build                                    |
| **Jan 14, 23:59 UTC (Jan 15, 00:59 Lagos)** | Final submission. Press "Submit project" |
| Jan 15 to 21                                | Community voting                         |
| Jan 22 to 28                                | Judging                                  |
| Jan 29                                      | Results                                  |
 
- **Prizes per track:** $13,000 / $5,000 / $2,000, paid in NOID. Half at the end, half a month later.
- **Voting decides who gets judged.** Only the **top three projects per track by locked NOID support** become finalists. A great build with no supporters is never judged for a prize. Voters lock at least 1 NOID and get it back.
- **Finalists are judged on:** functionality, implementation quality, real Parano1d integration, usefulness, originality, user experience. No weights are published.
- **Final submission needs:** working product, live website, public repo with source and setup steps, own X link, demo video of 3 minutes or less, how it uses Parano1d, and what was completed during the build period.
- README-only, empty or private repos do not qualify. The repo must stay public through judging.
- Disclose earlier work, dependencies and important third-party contributions.
 
## Product
 
1. Anyone posts a request.
2. Holders lock NOID behind it for 1, 7 or 30 days.
3. Requests are ranked by locked NOID and lock length.
4. A second ranking counts supporting wallets, so one whale does not decide everything.
5. A builder claims a request: **Wanted, Building, Shipped**.
6. When the lock ends, each holder closes their own vault and collects.
 
Locked NOID is a signal, not a payment. Builders do not receive it. Loud1d never holds user funds.
 
**Default ranking score:** `locked amount * lock length in days`, live vaults only. Show both numbers beside every rank so people can check it. Closed vaults stop counting.
 
## First job on Jan 1: the vault test
 
`node scripts/vault-test.mjs` runs it. The free steps work as soon as a node is up; the
spending steps need `--spend <amount>` and your go-ahead, because there is no testnet.
 
Prove the whole idea with one small real vault before building any UI:
 
1. Create a `timelocked_vault` with a short lock
2. Fund it
3. Verify it from our own node
4. Try to close it early (must fail)
5. Close it after the unlock height
 
Also answer these, because the UX depends on them:
 
- Which wallets can fund and close a vault: desktop app, CLI, Noidium web wallet?
  Docs confirm the desktop GUI (F7 Contracts) and the CLI both can. **Noidium is not
  mentioned anywhere in the docs**, so do not assume it works — this is the open
  question that decides whether ordinary holders can take part at all.
- Can someone fund the vault address with an ordinary payment from any wallet?
  Docs: "Funding is an ordinary authorized payment to the opening's address", but they do
  not address third-party wallets. The official wallet only enables funding when the next
  candidate block uses the contract relation. Needs testing.
- What do funding and closing really cost? Not stated. The vault test must measure it,
  because `FEE_FLOOR_MICRONOID` is currently a guess.
- How long until a new vault shows up as confirmed? Not stated. Finality is 18 blocks,
  so about 9 minutes at target, but measure it.
 
**Fallback if normal users cannot do this easily:** the tip bot with contract spending limits. Decide by Jan 2 with Muhammed.
 
## Parano1d vault facts
 
Source: https://docs.parano1d.org/contracts/api and `/contracts/templates`. Check there before relying on details.
 
- Block target is 30 seconds. A day is about **2,880 blocks**, and it is not a time guarantee. 7 days = 20,160 blocks. 30 days = 86,400 blocks. Show "about" in the UI.
- `timelocked_vault` fields: `owner`, `unlock_height`, `max_fee_micronoid`.
- Before `unlock_height`, nobody can spend, not even the owner. At or after it, the owner closes and collects.
- **Nothing returns automatically.** The owner must submit a close transaction. Remind people when their vault unlocks.
- The closing fee comes out of the vault, up to `max_fee_micronoid`. If the ceiling is below the required fee, the close fails. Set it with headroom.
- RPC amounts are whole **micronoid** integers. CLI amounts are decimal NOID.
- Contract RPC methods need **local owner scope**. Never expose the node's RPC to the internet.
 
### Useful RPC methods (prefix `paranoid_`, positional params)
 
| Method                                               | Use                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `getContractProtocol`                                | Check contracts are active and the runtime is available                                          |
| `createObject [definition]`                          | Build and validate vault terms. Returns `opening_hex` and an `o1...` address. Broadcasts nothing |
| `getObjectInstances [opening_hex, from_slot, limit]` | Find live funded vaults for those terms                                                          |
| `getObjectStatus [opening_hex, slot_index]`          | Check one vault. Compare `creation_id` too                                                       |
| `previewObjectCall`, `walletCallObject`              | Review, then close (owner's own wallet)                                                          |
 
```sh
parano1d-cli contract vault --help
parano1d-cli contract fund vault.json 1
parano1d-cli contract instances vault.json --limit 64
parano1d-cli contract call vault.json <slot> <creation-id> --close --preview
```
 
### Design traps
 
- **A vault has no memo field, so it does not say which request it supports.** The same owner, unlock height and fee ceiling always give the same address. Give every pledge unique terms (for example, add a small unique amount to `max_fee_micronoid`) and store which request those terms belong to.
- The backend must build the terms itself with `createObject`, then look for them on its own node. Never trust an amount, owner or status sent by the browser.
- Track each vault by `creation_id`, not only by slot. Slots are reused.
- Wait for confirmations and handle reorgs. A vault can disappear and come back.
- `u64` values do not fit in a JavaScript `Number`. Use `bigint` in code, strings in JSON and `numeric` in PostgreSQL.
- Nodes prune old transaction data. Save what you need when you first see it.
- An RPC timeout does not mean a payment failed. Check before trying again.
 
## Architecture
 
- **Frontend:** React, TypeScript
- **Backend:** NestJS, TypeScript, PostgreSQL
- **Chain:** our own Parano1d node, reached only by the backend
 
Suggested tables: `requests`, `pledges` (terms, address, request, status), `vaults` (creation_id, slot, amount, heights, last seen), `claims`, `status_history`.
 
Pledge states: `waiting_for_funds`, `confirming`, `locked`, `unlockable`, `closed`, `expired`.
 
Requests, claims and statuses live on our server, not on chain. Say so in the README.
 
Proof of wallet ownership is needed before someone can edit a request or claim. Work out the method during the vault test. If there is no simple message-signing method, use an edit link and say so.
 
Optional read-only data: Noidium public API, `https://api.noidium.com/v1` (no key needed). Use it for price or explorer links, never to verify a vault.
 
## Plan
 
| Days         | Work                                                                    |
| ------------ | ----------------------------------------------------------------------- |
| Jan 1 to 2   | Vault test, wallet answers, go or fallback                              |
| Jan 3 to 5   | Requests, pledges, vault verification                                   |
| Jan 6 to 7   | Ranking, wallet count, builder claims                                   |
| Jan 8 to 11  | Lighter days while Faaji gets finished: UI polish, reminders, bug fixes |
| Jan 12 to 13 | Live site, README, demo video                                           |
| **Jan 14**   | Submit early in the day                                                 |
| Jan 15 to 21 | Ask for votes every day                                                 |
 
**Start outreach on Jan 1, not Jan 15.** Post progress on X with #beyondquantum, share in the Parano1d Discord, and ask real holders which requests they want listed. Early users become voters. Never buy votes or use fake wallets.
 
## Scope
 
**Must have:** post a request, lock behind it, verified ranking, wallet ranking, claim and status, clear steps to get NOID back.
 
**Not now:** comments, notifications by email, tokens, paying builders, mobile app, moderation tools beyond hiding spam.
 
## Known limits (keep these in the README)
 
- One person can use several wallets, so the wallet count can be inflated.
- Locked NOID cannot be used until the lock ends, and its price can change.
- Requests, claims and statuses are stored on the Loud1d server.
 
## Prior art
 
Locking coins to rank content is not new. Hodlocker did it on BSV, and TokenLog ranked project backlogs by token holdings. The hackathon's own voting also uses NOID locks. Loud1d applies the idea to deciding what gets built on Parano1d. Never claim it is the first of its kind.
 
## To fix on the project page
 
The short description says "everyone gets their coins back". Change it to "holders get their coins back, minus network fees".
 
## Working rules for Claude
 
- Keep replies short and in plain English.
- Test with tiny amounts. Parano1d mainnet uses real NOID, so confirm with Muhammed before any transaction.
- Never ask for, print or store a wallet's master secret.
- Label sample requests as examples. Never show fake locks or fake supporters.
- Keep the README status table honest and current.
- Never commit private keys, `.env` files or API keys.
- Faaji (BNB hackathon) is due about the same time. Protect the must-have list first.
 