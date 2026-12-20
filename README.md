# Blanket Run

![checks](https://github.com/Govindgangele/Blanket-Run/actions/workflows/check.yml/badge.svg?branch=feat/platform)

Winter relief dispatch for one NGO warehouse and up to 20 shelters: reserve whole blanket orders, give each trip exactly one driver, and keep every load accounted for.

**[Demo video (2:27)](https://www.youtube.com/watch?v=4hDpwOuT_9Q)** · [Submission write-up](docs/SUBMISSION.md) · [AI use](docs/AI-USE.md) · [Credits](docs/CREDITS.md)

> **Status:** not deployed. The AWS stack is defined with AWS CDK and synthesizes, but no live AWS run has happened. The tests and the demo use local code and fictional data.

![Warehouse dispatch board showing a trip that needs review](docs/images/dispatch-board.jpg)

*The warehouse dispatch board in local practice mode, with fictional data.*

## The problem

Blankets pile up in a warehouse while shelters ask for them by phone. The same stock gets promised twice, two drivers think they own one trip, and when a delivery falls through nobody can say who holds the load.

## How it works

1. The warehouse reserves a whole order, ranked by urgency, cutoff and queue age.
2. One volunteer driver claims the trip. A second claim fails.
3. Pickup is checked against the physical label and the driver reference.
4. If a shelter cannot receive, the load is rerouted with the same driver, who must acknowledge the new route.
5. The receiving shelter enters the counted quantity. A replayed receipt changes nothing.

## AWS tools we ran locally

- **AWS CDK** (AWS open-source framework) defines the whole stack and synthesizes it. The demo video shows this.
- **DynamoDB Local** ran a contention probe: five 20-actor runs, each with one winner ([record](docs/local-dynamo.json)). It tests a probe fixture, not our deployed handlers.
- **127 offline tests** (domain 26, API 22, web 48, infra 12, QA 19). GitHub Actions runs them on every push.

## AWS design (not deployed)

```mermaid
flowchart LR
  P[Coordinator, driver, shelter] --> A[React app on Amplify Hosting]
  P -->|sign in| C[Cognito]
  A -->|JWT| G[API Gateway HTTP API]
  G --> L[Lambda: API]
  T[EventBridge Scheduler, every minute] --> S[Lambda: expiry sweep]
  L --> D[(DynamoDB single table)]
  S --> D
  L -.-> W[CloudWatch Logs]
  S -.-> W
```

## Try it locally

Use Node.js 24. From the repository root, run `npm --prefix=web ci`, then start these in two terminals.

    npm --prefix=web run mock
    npm --prefix=web run dev -- --host 127.0.0.1

Open http://127.0.0.1:5173/ and leave the VITE settings unset to get the practice accounts.

## Team

Hariom Gupta (web console), Harsh Kumar Singh (domain rules), Govind Gangele (API and DynamoDB adapters), Dev Pratap Singh (AWS stack, acceptance tests, release docs).

## Platform and verification

The demo design connects Amplify Hosting to a Cognito-protected API Gateway HTTP API. Node 24 Lambdas use one DynamoDB table for reservations, custody, command receipts and events. EventBridge Scheduler runs a private sweep once a minute. CloudWatch retains short-lived operational logs.

All paths use /api. Reads include /me, /board, /allocation-preview and trip details, candidates and events. Mutations cover /stock, /warehouse/pause, /orders, /allocate and trip actions. Supply a Cognito access token and a fresh UUID Idempotency-Key for each new intent. Reuse that key and identical body after response loss. See [the contract](shared/openapi.json) for exact payloads.

- [D deployment and hosting](infra/README.md)
- [Isolated demo and acceptance tests](qa/README.md)
- [AI disclosure](docs/AI-USE.md) and [credits](docs/CREDITS.md)

The infrastructure and QA tests run offline with disposable handlers and fictional fixtures. Live AWS contention and end-to-end results are unverified. The pilot is limited to one region, a single warehouse, full loads and synthetic data.

## Reproduce the checks

Use Node.js 24. Run the following from the package root. Only initial dependency installation needs npm registry access.

    node tools/check.mjs
    npm --prefix infra ci
    npm --prefix infra test
    npm --prefix infra run build
    npm --prefix qa ci
    npm --prefix qa test
    npm --prefix qa run build

The infrastructure and QA folders own independent lockfiles. The live commands require an authorized demo account. No credentials belong in the project.

## Results and limits

[Local test report](docs/local-report.html) · [Local transaction observations](docs/local-dynamo.json)

On 20 December 2026, the independent local transaction probe observed five 20-actor runs with one successful transaction, nineteen conditional failures and a single slot, event and receipt in each run. Every run kept 20 units on hand with all 20 reserved and none out or delivered. Repeating the committed transaction did not change a row. The two-actor run also produced a single winner. These observations cover the probe only. Delivery and return tests use scripted responses locally. Run the live suite before making claims about the integrated service.
