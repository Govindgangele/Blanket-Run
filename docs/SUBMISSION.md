# Blanket Run: submission write-up

[Demo video (2:27)](https://www.youtube.com/watch?v=4hDpwOuT_9Q)

## Problem

In winter relief, blankets pile up in an NGO warehouse while shelters ask for them by phone and message. Two shelters get promised the same stock, two drivers think they own one trip, and when a delivery falls through nobody can say who is holding the load.

## What we built

Blanket Run is a dispatch app for one warehouse and up to 20 shelters. It tracks a single blanket order from request to counted delivery.

- The warehouse reserves a whole order. The server ranks waiting requests by urgency, cutoff, queue age and ID, and shows the proposed list before staff approve it.
- One volunteer driver claims a trip. Twenty drivers racing for one trip produce exactly one winner and one slot.
- Pickup is verified against the physical label and the driver reference.
- If a shelter cannot receive, the warehouse reroutes the load while the same driver keeps custody. The driver must acknowledge the new route before the new shelter can receive. The old shelter is blocked.
- The receiving shelter enters the counted quantity. A wrong count opens a review. A replayed receipt changes nothing.
- A load that cannot be delivered comes back through a counted return. A damaged or short return opens an incident that blocks restocking.

Team: Hariom Gupta (web console), Harsh Kumar Singh (domain rules), Govind Gangele (API and DynamoDB adapters), Dev Pratap Singh (AWS stack, acceptance tests, release docs).

## Where AWS fits

We ran AWS tools on our own machines. AWS CDK, AWS's open-source framework, synthesizes the stack, and the demo video shows it. DynamoDB Local ran the contention probe described below. No AWS cloud service was called.

The stack is defined in `infra/` as code (AWS CDK). It uses:

- Amplify Hosting for the web client.
- Cognito for invited users, with an API Gateway HTTP API JWT authorizer on all 24 routes.
- Two Node 24 Lambda functions: one for the API and one private sweep for expiries.
- One DynamoDB table. Conditional transactional writes make the claim race safe and keep command receipts for replay.
- EventBridge Scheduler to run the sweep every minute.
- CloudWatch Logs with seven-day retention.

## What we actually measured

- Offline tests, run on the integrated code: domain 26, API 22, web 48, infra 12, QA 19. All 127 passed. Both Lambda bundles build with the real domain.
- The infra test synthesizes the CloudFormation template and checks the 24 JWT-protected routes, the single DynamoDB table, Node 24 runtimes, the one-minute schedule, CORS and least-privilege roles.
- `docs/local-dynamo.json` records a local DynamoDB probe: five 20-actor runs, each with one winner and nineteen conditional failures. It tests a QA fixture, not our deployed handlers.

## Not verified

At the time of writing, the stack has not been deployed by the team and tests T01 to T18 have not run against a live stack. No result in this repository claims otherwise. `docs/evidence/run.json` exists only if a real run created it. The QA runner writes that file itself and nothing else may.

## Limits

One region (ap-south-1), one warehouse, full loads only, synthetic fictional data, no weather ranking. The AWS account is on the Free plan, which restricts some services.

## AI use and credits

See `docs/AI-USE.md` and `docs/CREDITS.md`. ChatGPT and OpenAI Codex assisted with the starter, domain, API and Role D code. Anthropic Claude assisted with the final Role D integration, the write-up and the demo script. Fonts are IBM Plex under SIL OFL 1.1. All packages are unmodified.
