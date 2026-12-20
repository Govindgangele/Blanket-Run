# Blanket Run API | Member C

Start in the checkout root with Node 24. No AWS account is needed for these commands.

```sh
node tools/check.mjs
npm --prefix api ci
npm --prefix api test
npm --prefix api run build
```

The shared OpenAPI file supplies the routes and request schemas. The offline suite uses in-memory storage. Focused tests use a fake Domain. The delivery integration test imports the real domain and checks rerouting, old-site access, acknowledgment and duplicate receipt rejection. It checks routing, permissions and selected transaction flows. It does not certify all 24 operations or concurrency on AWS. The team fixture server is separate and read-only.

## Integration contract

- Member A sends /api paths and a Cognito access token. Include an Idempotency-Key UUID on writes. Retain the same body and key after an uncertain response. Refresh on 409. Query parameters are limited to cursor on trip events.
- Member B exports preview, candidates and plan from domain/index.ts. Use OpenAPI operationId for command.op, including start-return and confirm-return. The internal scheduler operations are expireClaim, expireOrder and overdue. Worker inputs use expectedVersion, plus expectedTripVersion for an assigned order or expectedRouteRevision in travel. Pickup driverRef is replaced with the resolved subject after validating the alias. Include balances and deltas in plan.event. Domain owns all policy decisions, state transitions and lock changes. Keep SK changes distinct.
- Member D must run npm --prefix api run release before packaging. The release check rejects BOUNDARY_STUB. Ordinary builds with that marker are for local integration only. Use Node 24 and api/dist/http.mjs and api/dist/sweep.mjs with named handler exports. HTTP API v2 must retain the /api prefix. Protect every route with a Cognito JWT authorizer configured for the correct issuer and client. Disable direct public Lambda invocation. Configure CORS at Gateway for the exact app origin, Authorization, Content-Type and Idempotency-Key. Invoke sweep privately every minute.
- Provide TABLE_NAME, RUN_ID, APP_CLIENT_ID and ALLOWED_ORIGIN through deployment configuration. The worker uses the first two. String PK NET#<RUN_ID>, SK as specified on TRD page 3. Seed SITE#MAIN, destination sites, WH, and enabled USER#sub records with unique opaque actorRef and assigned siteId. Use ttlEpoch for CMD cleanup after eight days. Never use TTL for physical inventory. Allow scoped transactional reads/writes and base table query. Confirm with D before deploying.
- Board lists and event history are for the pilot size. Events are fetched in DynamoDB pages and sorted in memory before issuing 25-row response pages. Use a fresh partition per demo. No live weather ranking.

## Optional AWS T06 race

Only on an authorized, dedicated test stack, with an unused RESERVED trip, no active drivers and no competing workflows. This changes the test data. Use short-lived read access for table inspection. Set TABLE_NAME, RUN_ID, AWS_REGION, CONFIRM_DEMO_RUN equal to RUN_ID, DEMO_API ending in /api, DEMO_TRIP and DEMO_TOKENS as a private JSON array of 20 different volunteer access tokens. Obtain credentials through your team's secure setup. Never send tokens in chat, store them in Git or include them in evidence.

Run npm --prefix api run race. Inspect sanitized output for one success, 19 TAKEN conflicts, exactly one matching slot and claim event and unchanged warehouse counts. Look up requestId and tripId in HTTP Lambda logs. An unknown result fails the run. Inspect the table before resetting. Do not count replayed commands as additional winners.

## Review and credits

Suggested PR title: Add v4 Lambda adapters, conditional DynamoDB writes and offline tests. Review authorization, transactional guards, command replay and the expiry protocol with Member B. Require a real domain integration run and demo evidence before release.

AI disclosure for D: OpenAI Codex assisted with the TypeScript adapters, test doubles, demo race script, build setup and documentation. Review changes and record real deployment evidence separately. Direct packages and licenses are in DEPENDENCIES.md. The lockfile records transitive sources and versions.

## Integration notes for A, B and D

- A: use pickupAddress only for an unpaused valid claim or a warehouse return. Address is optional and appears only during acknowledged travel before cutoff. Keep custody and dispatch contact visible during review. A missing address never implies delivery or release.
- A and D: correlate X-Request-Id with the structured requestId log field. Configure API Gateway CORS exposeHeaders to include X-Request-Id and verify from the browser on the demo stack. Gateway-generated failures that bypass Lambda may have different headers.
- A and B: keep UTC strings intact, including sub-millisecond fractions. Equality closes the window. Do not reconstruct validUntil from a JavaScript Date.
- A: a confirmed duplicate intake or correction returns 409 DUPLICATE_REFERENCE. A changed payload under a prior command key remains KEY_REUSED. Reconcile the prior entry before creating any new intake.
