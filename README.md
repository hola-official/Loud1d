# Loud1d

Parano1d's most wanted list. Holders lock NOID behind what they want built. Builders
pick it up. When the lock ends, **holders get their coins back, minus network fees**.

Built solo by Muhammed ([@hola-official](https://github.com/hola-official), Lagos) for
the Parano1d BEYONDQUANTUM hackathon, Apps & Social track.

Locked NOID is a **signal, not a payment**. Builders never receive it, and Loud1d never
holds user funds: every vault is owned by the holder who funded it, and only they can
close it.

## Status

Honest, and short, because almost nothing is built.

| Part | State |
|---|---|
| Vault facts checked against the Parano1d docs | **done** |
| Parano1d node | **synced to mainnet, height 444,990** |
| Contract spending active? | **yes** — activation 210,537 is long past |
| `core/` terms, RPC, pledges, ranking, claims | **written, 68 tests pass** |
| Server: requests, claims, ranking, pledges | **run against the live node over HTTP** |
| Wallet ownership proof | **not implemented** — every write is refused |
| PostgreSQL store | written and migrates; never run, no credentials |
| Vault test, free half | **passes on mainnet**, nothing broadcast |
| Vault test, spending half | **blocked** — the wallet holds 0 NOID |
| Frontend | **mounts and renders against the live stack**; never seen in a browser |
| Ranking, wallet count, builder claims | not started |
| Frontend, backend, database | not started |

**Nothing has been spent.** A node is synced and the free half of the vault test passes
against real mainnet, but no transaction has been made.

## Why there is no test vault yet

Parano1d has **no public testnet and no faucet**. Mainnet is the only network, so the
vault test moves real NOID. The project's own rule is to confirm before any transaction,
so `scripts/vault-test.mjs` splits in two:

```sh
node scripts/vault-test.mjs              # free: protocol, terms, determinism. Broadcasts nothing.
node scripts/vault-test.mjs --spend 0.01 # the full five steps, spending real NOID
```

The free half is genuinely free — the docs say `createObject` "does not broadcast or
charge".

It needs a node:

```sh
parano1d --check-hardware     # last line must read NODE READY
parano1d                      # then: parano1d-cli status
```

`parano1d-cli` ships inside the Core archive alongside `parano1d`, from the project's
GitHub releases. It is **not on npm**, and the GUI package does not include it.

## The bug worth knowing about

The plan's way of telling pledges apart was to "add a small unique amount to
`max_fee_micronoid`", because a vault has no memo field and its address is a commitment
to its terms.

That field is the **fee ceiling for the closing call**, and the docs say "a ceiling below
the required fee can prevent a call". Terms cannot be changed after funding. So a ceiling
set too low means the holder's NOID never comes back — the exact opposite of what this
product promises.

`core/src/terms.ts` keeps the idea and removes the danger: uniqueness is only ever added
**above** a generous floor, never by lowering a ceiling. `core/src/terms.test.ts` asserts
that invariant for every lock length and every offset, because it is the one property
this product cannot get wrong.

The floor is currently **0.05 NOID**, which is a guess. The vault test has to measure a
real closing fee and replace it.

## Verified against real mainnet, for free

`createObject` neither broadcasts nor charges, so the design could be checked without
spending anything:

- **Contract spending is active** — `active_at_next_block: true`, activation height
  210,537 against a tip of 445,033. `next_block_time_seconds` is now 30, confirming the
  fork; before it the target was 20.
- **Identical terms give an identical address.** The assumption the uniqueness scheme
  exists for, now measured rather than inferred.
- **A one-micronoid change in the fee ceiling gives a different address.** So the scheme
  works.
- **`opening_hex` is 699 bytes**, exactly as documented.

One correction it forced: **`createObject` wants u64 as bare JSON numbers**, and rejects
strings with `invalid type: string "20", expected u64`. Responses still need large numbers
kept as strings, or JavaScript rounds past 2^53, so `core/` handles both directions with
no float involved either way.

## Other things the docs settled

- Finality is **18 blocks**, maximum reorg **17**, so `core/` puts 36 blocks of headroom
  on every unlock height. A day is nominally **2,880 blocks** at the 30-second target —
  a block count, never a clock, so the UI says "about".
- Block bodies are **pruned after 42 blocks**. There is no full history to rebuild from.
- **Keep `opening_hex`.** It cannot be recovered from a chain hash. If the database loses
  one, that pledge cannot even be found again.
- Each deposit is a separate instance needing its own closing call and fee, so "close
  everything" is a loop, not one transaction.
- Identify an instance by `(slot_index, creation_id)`. Slots are reused.
- Contract RPC grants **local owner scope**. `core/src/rpc.ts` refuses any non-loopback
  endpoint outright, so a stray environment variable cannot point it at a public node.
- `u64` does not fit a JavaScript number, so RPC responses are parsed with large numbers
  left as strings and converted to `bigint` deliberately.

## Open question that decides the product

**Can an ordinary holder fund and close a vault?** The docs confirm the desktop GUI and
the CLI can. The Noidium web wallet is **not mentioned anywhere**. If holders need to run
a node to take part, the audience is tiny, and the plan's fallback — a tip bot with
contract spending limits — becomes the product instead.

## Known limits

- One person can use several wallets, so the wallet count can be inflated.
- Locked NOID cannot be used until the lock ends, and its price can change.
- Requests, claims and statuses are stored on the Loud1d server, not on chain.

## Prior art

Locking coins to rank content is not new: Hodlocker did it on BSV, and TokenLog ranked
backlogs by token holdings. The hackathon's own voting uses NOID locks too. Loud1d
applies the idea to deciding what gets built on Parano1d. Not the first of its kind.

## Disclosure

Planning and the `core/` package were written on **Dec 31, 2026**, before the Jan 1 build
window opens. This is disclosed here and in the submission.
