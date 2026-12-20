# Acceptance tests

Run from the repository root on Node 24. The first three commands are offline after installation. The last one requires the merged domain implementation.

    npm --prefix qa ci
    npm --prefix qa test
    npm --prefix qa run build
    npm --prefix qa run ranking

The offline adapter replays synthetic states to test the assertions. It cannot establish cross-client safety. The full acceptance matrix in test-plan.json stays unexecuted until actual observations are recorded separately.

## Authorized stack only

Use a private AWS profile with permission to read STS identity and the demo stack, create only demo Cognito users, sign in, seed rows transactionally and query the demo partition. Reset also updates the existing CloudFormation stack. Review account, costs and permissions first. Set BR_DEMO_ACCOUNT locally to the independently confirmed account ID. Run one scenario per fresh namespace, with no competing operators. Git Bash examples follow.

    BR_APPROVE=seed npm --prefix qa run seed -- race
    BR_APPROVE=race npm --prefix qa run race
    BR_APPROVE=reset npm --prefix qa run reset -- delivery
    BR_APPROVE=e2e npm --prefix qa run e2e -- delivery
    BR_APPROVE=reset npm --prefix qa run reset -- return
    BR_APPROVE=e2e npm --prefix qa run e2e -- return
    BR_APPROVE=reset npm --prefix qa run reset -- demo

Use seed only for the first unused namespace. Reset updates just RunId through the previous CloudFormation template and seeds it after both functions converge. Each fresh namespace creates new synthetic users. Review usage before repeated resets. Keep qa/.private/ restricted to your OS account and outside screenshots, backups and commits. Generated passwords are never printed. For a partial seed failure, inspect the failure privately and use a fresh namespace. No destructive rollback.

| Mode | Expected behavior and remaining checks |
|---|---|
| demo | W sees 20 available. River requests first. Urgent North wins. Use two browser profiles for V01 and V02. W approves, one driver claims, W validates label and driver, North reports a change, W redirects, driver acknowledges, River counts 20 and receives. |
| race | T06 authenticates 20 independent drivers before the barrier. Require 1 winner, 19 definite conflicts, one slot and one claim event. Check the winning receipt and unchanged totals. Unresolved outcomes fail. |
| delivery | Two-driver contention, pickup, review, stale destination and stale proposal, reroute, acknowledgment, wrong count and receipt replay. T10–T12 and T17. |
| return | No alternate shelter. Refuse a short count, accept all 20, replay and verify stock exactly once. T13. |
| checks | T01, T02 and T05 exercise duplicate intake, invalid inputs, concurrent requests, stale queue and simultaneous approvals. T03 includes 10, 20 and 40 units. Run ranking for exact ties and all six permutations of T04. |
| slot | T07 races two trips from two sessions for one driver. Replay the winning key, then try a changed payload. |
| expiry, hold | T08 waits for a real deadline or a 15-minute hold, respectively, plus up to 150 seconds. Run e2e immediately after reset. A new driver takes the reopened trip in hold. |
| pause, cancel, reverse | T09 blocks pickup after pause or cancellation. T10 reverse tries reporting after delivery. |
| resume, overdue | T14 checks fresh acknowledgment after a resolved count issue or rejects resuming past the real cutoff. |

For each additional mode, use the same pair of reset and e2e commands as delivery with the mode name changed. Only race uses the race command. Keep every result tied to its deployed source commit. A successful real run creates docs/evidence/run.json for the latest case plus a separate archive per run. Never use a previous report as proof of a failed rerun. Reports list covered cases only. A failed test emits a sanitized script location. Examine restricted CloudWatch logs for details. Do not commit raw snapshots.

## Integration checks that still require people or controlled interleavings

- B and C exercise exact orderings of pickup against expiry, cancellation and pause, delayed cleanup, duplicate old worker delivery after reassignment, and membership revocation between read and transaction. Check the losing command made no business change. Repeat an approval across a cutoff. Track remaining T05, T08, T09, T15 and T16 cases explicitly.
- C checks a disabled identity, expired token, wrong site, and non-owner projections. D checks unauthenticated access, redacted boards and the previous destination after reroute. Run the suite against the actual actor, event and receipt layouts before claiming compatibility.
- A and D perform T15 and T18 on the real app at 360 px and with keyboard navigation. Fail a poll, disconnect during a write, reconnect, replay the same key, and confirm stale handoff is blocked. Observe a reopened trip within 15 seconds on a healthy connection. Switch to a fresh run and check prior actors cannot see it.
- B reconciles net = onHand + out + delivered, reserved inside onHand, slot and shelter uniqueness, signed adjustments and trip states after every run. C matches a sanitized trace to its event. Verify the evidence commit with git and run node tools/check.mjs --release after review.

## Local transaction probe

Use Java 17 or later with an independently installed [DynamoDB Local](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/DynamoDBLocal.DownloadingAndRunning.html). Review the AWS distribution license first. Set DDB_LOCAL_HOME to the directory containing DynamoDBLocal.jar and DynamoDBLocal_lib. For example in PowerShell, use the extracted directory on your computer.

    $env:DDB_LOCAL_HOME = "C:\Tools\DynamoDBLocal"
    npm --prefix qa run local

The probe launches its own in-memory Java process on a temporary port. The SDK points only to 127.0.0.1 with disposable local credentials. Each fresh partition gets a 20-unit reserved trip. Seven transactional items check user, warehouse and order, create a slot, conditionally update the trip and save an event and command receipt. Exactly one actor may win. The probe requires the losing writes to fail the trip condition, compares inventory before and after, retries the winning write and verifies the stored result survived. It closes the process on completion.

The two-actor probe and five 20-actor probes exercise a QA fixture. They do not execute team handlers, JWT verification, hosted conflict retries or the receiving UI. Local data is written only to qa/test-results/local-dynamo.json. Never copy it to docs/evidence/run.json.
