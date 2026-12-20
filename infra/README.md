# Demo infrastructure

Use Node 24 and the AWS CLI v2. Commands run from the repository root. The inventory is read-only and can run before installing dependencies.

    node infra/inventory.mjs
    npm --prefix infra ci
    npm --prefix infra run build
    npm --prefix infra test

Check the existing pool, client, API, authorization, CORS, table keys, TTL, execution roles, functions, Amplify, Scheduler, legacy rule and monthly USD 5 email budget in the owning account. UNKNOWN means the check was inconclusive. Resolve it first. Keep output private. The budget is a warning, not a spending cap. Review expected Lambda, DynamoDB, Cognito, logs, hosting, Scheduler and CDK bootstrap costs with the owner. No deployment is implied by a successful test.

## Reviewed rollout

1. Integrate B, C, A and D in that order. Start with a clean checkout of the exact approved SHA. Use npm ci in each package. Run the real domain checks and C's release script below. Check the resulting bundles have named handler exports. The test stack fabricates throwaway entry points only in the OS temporary directory.
2. Use a dedicated demo account in ap-south-1. Do not deploy alongside manual resources with matching names. Reconcile ownership of existing resources with the owner, then use a reviewed resource import or a separate authorized account. The entry point refuses a first deployment with collisions. Avoid dual schedules. Review the stack diff and confirm CDK bootstrap exists. Bootstrapping can incur charges and requires separate approval.
3. From Git Bash, after approval, use the commands below. Set BR_DEMO_ACCOUNT independently to the intended 12-digit account ID locally. Use a named AWS profile or temporary login, never committed keys. The deploy command reruns tests, builds packages and recreates api/dist with C's release command.

    npm --prefix api run release
    npm --prefix infra run synth
    BR_APPROVE=deploy npm --prefix infra run deploy

4. Give A the ApiOrigin, UserPoolId and AppClientId outputs via the team channel. The publisher reads those outputs as VITE_API_URL, VITE_USER_POOL_ID and VITE_CLIENT_ID. It rebuilds web/dist, rejects hidden files, source maps and symlinks, uploads only that directory to the manual demo branch, polls Amplify and checks the index.

    BR_APPROVE=publish npm --prefix infra run publish-web

5. Validate direct and deep links, refresh and sign-out in separate browser profiles. Verify the AllowedOrigin exactly matches the Amplify hostname. Check an unauthenticated GET /api/me returns 401 and the approved origin can preflight a PATCH with authorization, content-type and idempotency-key. Confirm the two Lambda environment sets point to the same run. Confirm private invocations each minute via Lambda metrics and correlate a sanitized HTTP request with its DynamoDB event. A failed invocation or test timeout remains unresolved. Logs retain seven days. API logs exclude tokens and bodies. Review C's application logging for secrets before recording.
6. During a reset, stop UI writes until CloudFormation finishes and refresh sessions. The table is retained on stack deletion. A reset does not remove any users or previous partitions. Review retention, log costs and explicit teardown with the account owner after evidence collection. No teardown runs automatically.

Both functions have separate roles, table operations constrained to NET#RunId and their own log streams. Only Scheduler may invoke the sweep through its role. Command TTL uses ttlEpoch. Application deadlines are enforced by the API and sweep. A single-region demo uses strongly consistent base-table reads. No GSI, text notifications, public worker, browser AWS keys or client-supplied roles are required.

## Read-only service checks

After the stack and web app are available, run the following with the approved profile and BR_DEMO_ACCOUNT set. These checks send read-only HTTP requests and inspect AWS configuration. Review service costs before a hosted run.

    BR_APPROVE=smoke npm --prefix infra run smoke

The script checks the exact deployed route set, JWT issuer and audience, both runtimes and shared environment, scheduler target, 401 response, positive and negative CORS checks, hosted index and deep-link fallback. Schedule configuration alone cannot demonstrate an invocation. Run the timer cases and inspect Lambda metrics too.
