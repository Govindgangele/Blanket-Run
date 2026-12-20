# Blanket Run

[Independent test report](docs/local-report.html) · [Local transaction observations](docs/local-dynamo.json)

An NGO coordinator reserves whole winter blanket orders. A volunteer claims a trip, a warehouse checks the physical pickup and the receiving shelter confirms the count. If a shelter cannot receive the load, the coordinator can redirect it. The same blankets stay in transit until an acknowledged delivery or a counted return.

## Platform and verification

The demo design connects Amplify Hosting to a Cognito-protected API Gateway HTTP API. Node 24 Lambdas use one DynamoDB table for reservations, custody, command receipts and events. EventBridge Scheduler runs a private sweep once a minute. CloudWatch retains short-lived operational logs.

All paths use /api. Reads include /me, /board, /allocation-preview and trip details, candidates and events. Mutations cover /stock, /warehouse/pause, /orders, /allocate and trip actions. Supply a Cognito access token and a fresh UUID Idempotency-Key for each new intent. Reuse that key and identical body after response loss. See [the contract](shared/openapi.json) for exact payloads.

- [D deployment and hosting](infra/README.md)
- [Isolated demo and acceptance tests](qa/README.md)
- [Release checklist](docs/RELEASE.md), [AI disclosure](docs/AI-USE.md) and [credits](docs/CREDITS.md)
- [Submission write-up](docs/SUBMISSION.md) and [demo video script](docs/DEMO-SCRIPT.md)

This branch contains offline synthesis and QA tests using disposable handlers and fictional fixtures. Live AWS contention and end-to-end results remain unverified. Only actual test runs should produce evidence. The pilot is limited to one region, a single warehouse, full loads and synthetic data.

## Reproduce the checks

Use Node.js 24. Run the following from the package root. Only initial dependency installation needs npm registry access.

    node tools/check.mjs
    npm --prefix infra ci
    npm --prefix infra test
    npm --prefix infra run build
    npm --prefix qa ci
    npm --prefix qa test
    npm --prefix qa run build

The included shared contract, fixtures and baseline checker are unchanged inputs for standalone verification. Keep the team's versions during integration. The infrastructure and QA folders own independent lockfiles. The live commands require the reviewed integrated app and an authorized demo account. No credentials belong in the project.

## Results and limits

On 20 December 2026, the independent local transaction probe observed five 20-actor runs with one successful transaction, nineteen conditional failures and a single slot, event and receipt in each run. Every run kept 20 units on hand with all 20 reserved and none out or delivered. Repeating the committed transaction did not change a row. The two-actor run also produced a single winner. These observations cover the probe only. Delivery and return tests use scripted responses locally. Run the live suite before making claims about the integrated service.
