# Blanket Run domain

`index.ts` exports `preview`, `candidates`, and `plan` with the types in `shared/contract.ts`.
The rules use the server clock, identity and IDs supplied by the caller. The API
bundles this TypeScript source directly.

- `preview` ranks live orders from `WH.waitingIds` by urgency, cutoff, queue age and binary ID.
  It skips orders too large to fit and reports the shortage for each one.
- `candidates` ranks exact-quantity waiting orders for a trip in review. The
  warehouse confirms the first ranked shelter before submitting the reroute.
- `plan` returns versioned business changes and one event with affected records,
  stock deltas and resulting balances. Allocation events also retain the inputs
  that determined the winning order of requests. Member C commits the transaction, checks
  membership and pickup identity, stamps the actor, and guards command replay and
  permanent intake reference uniqueness.

The worker commands are `expireClaim`, `expireOrder`, and `overdue`.
At the receiving cutoff, an undeparted order expires and its reservation closes.
An in-transit load goes to review with its driver and stock still assigned to the trip.
The warehouse records its full-count confirmation and the shelter's agreement in
the reason for a resume. A warehouse report during a return opens a discrepancy
that blocks ordinary restocking and requires physical reconciliation.

## Checks

Run from the repository root with Node.js 24.

```sh
npm --prefix domain ci
npm --prefix domain test
npm --prefix domain run build
node tools/check.mjs
```

The tests use a fixed clock, frozen snapshots and an in-memory application of
planned changes. They compare the BR-101 progression with the eight reference
snapshots and reconcile the ledger and pointers after each accepted transition.
AWS transaction atomicity, Cognito and deployed clients require the team's test stack.

| Rejected case | Expected result |
| --- | --- |
| Invalid quantity, deadline, urgency reason or label | 400 with no planned writes |
| Invalid queue, missing required linked row or mismatched pointer | Fail closed with no planned writes |
| Reserved or out stock is below the linked trip's load | 503 `INVALID_SNAPSHOT` |
| Correction would consume a reservation | 409 `INSUFFICIENT_STOCK` |
| Stale allocation or reroute proposal | 409 `QUEUE_CHANGED` |
| Claimed trip or occupied driver slot | 409 `TAKEN` |
| Allocation, claim or pickup during pause | 409 `PAUSED` |
| Late pickup or receipt | 409 `EXPIRED` |
| Request from a previous destination | 404 `NOT_FOUND` |
| Unacknowledged route or counted quantity mismatch | 409 `ACK_REQUIRED` or `COUNT_MISMATCH` |
| Return with an open discrepancy | 409 `WRONG_STATE`, with the load still out |

## Dependency and AI disclosure

The domain has no runtime dependencies. TypeScript 7.1.2 and its platform
packages are used as published under Apache-2.0 for the build.
[TypeScript on npm](https://www.npmjs.com/package/typescript/v/7.1.2)

OpenAI Codex helped read the requirements and adapters, implement the rules and
tests, and run local verification. Member C is the designated reviewer.
