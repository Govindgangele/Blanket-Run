# Demo video script (target 2:45, hard limit 3:00)

Planning notes written before recording. AWS was not deployed, so Version A was not used.

Rules: show only what is real. Hide the AWS account ID, emails and tokens. Fictional data only. Upload as public or unlisted YouTube and check it plays signed out.

## Version A: use this if the deploy and race passed

| Time | On screen | Say |
|---|---|---|
| 0:00 | Title and the repo name | "Blanket Run helps one NGO warehouse get winter blankets to shelters without double-promising stock." |
| 0:10 | Console tabs: Amplify, API Gateway routes, DynamoDB table, Lambda, EventBridge schedule (quick cuts, account ID hidden) | "It runs on AWS: Amplify hosts the app, Cognito signs users in, API Gateway checks every request, Lambda runs the rules, DynamoDB keeps the ledger, EventBridge runs a one-minute sweep." |
| 0:35 | Warehouse, Waiting: allocation preview | "River asked first. North is urgent. The server ranks them and the coordinator approves." |
| 1:00 | Terminal: `BR_APPROVE=race npm --prefix qa run race` output | "Twenty drivers claim one trip at the same moment on the real stack. One wins, nineteen are rejected, one slot, one event, stock unchanged." |
| 1:25 | Warehouse: verify pickup (label and driver) | "Pickup is checked against the physical label and the driver." |
| 1:45 | North reports a change, then the reroute to River. North's stale receipt attempt is refused | "The load stays with the same driver. The old shelter can no longer receive it." |
| 2:05 | Driver accepts the route. River enters 20, delivery confirms. Replaying it changes nothing | "The driver acknowledges, River counts twenty, and the receipt is recorded once." |
| 2:30 | CloudWatch log or DynamoDB event with the request ID | "Every action is traceable to one request ID." |
| 2:40 | Credits card | "Built by Hariom, Harsh, Govind and Dev." |

Say only what was observed. If a step above did not run, cut that row.

## Version B: use this if AWS was not deployed (honest local demo)

State this on screen in the first five seconds: "Local demo on fictional data. The AWS deployment was not completed before the deadline."

| Time | On screen | Say |
|---|---|---|
| 0:00 | Title plus the caption above | Problem in one sentence, then the caption. |
| 0:20 | Terminal: all test suites passing (127 tests) | "The domain rules, API, web client and AWS stack code all pass their offline tests." |
| 0:45 | Terminal: `npm --prefix infra test` and the 24 JWT routes in the synthesized template | "The AWS stack is written as code and synthesizes with 24 protected routes. We did not deploy it live." |
| 1:10 | Web app in practice mode: warehouse approves, driver claims, pickup, reroute, River counts 20 | "This walkthrough uses built-in sample data. No writes go to a server." |
| 2:15 | README limits section | "What is verified, and what is not." |
| 2:35 | Credits card | Team names. |
