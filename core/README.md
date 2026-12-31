# @loud1d/core

Vault terms and node RPC. No UI and no server: the part that has to be right.

```sh
pnpm install
pnpm test       # 18 tests
```

## `terms.ts`

Builds a `timelocked_vault` definition for one pledge.

A vault has exactly three fields and **no memo**, so nothing in it says which request it
supports, and identical terms give an identical address. Pledges must therefore differ in
their terms. Uniqueness is added **above** a generous fee floor and never by lowering a
ceiling, because `max_fee_micronoid` is the ceiling for the closing call and a ceiling
below the required fee can stop the close — permanently, since terms cannot change.

That invariant is the first test in the file and the reason this package exists.

## `rpc.ts`

A typed client for the `paranoid_` methods, enforcing two documented rules in code:

- **Loopback only.** Contract methods grant local owner scope, so `assertLoopback`
  refuses any non-loopback endpoint rather than trusting configuration.
- **No silent rounding.** `u64` exceeds JavaScript's safe integer range, so responses are
  parsed with large numbers kept as strings and converted to `bigint` deliberately.

A timeout is reported as "this does NOT mean it failed: check the chain before sending it
again", because that mistake costs real money.

## State

**Never run against a node.** Every type here comes from the documentation. The shapes are
unverified until `scripts/vault-test.mjs` runs.
