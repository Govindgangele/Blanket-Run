# Member A • web

React web client and role UX. Use VITE_API_URL as the API origin and append /api exactly once. Generate dist/.

Own the package manifest, lockfile, build and test commands in this directory. Read the shared contract before implementation. Never commit secrets.

## Field Ledger

Local checks cover the warehouse, shelter and volunteer workflows. The team still needs to verify Cognito sessions, concurrent claims and receipt replay on the deployed stack.

Use Node 24 as in CI. From the repository root, run the following commands.

```sh
node tools/check.mjs
npm --prefix=web ci
npm --prefix=web test
npm --prefix=web run typecheck
npm --prefix=web run build
```

For local review, start the mock and the dev server in separate terminals.

```sh
npm --prefix=web run mock
npm --prefix=web run dev -- --host 127.0.0.1
```

Open the loopback address Vite prints, normally http://127.0.0.1:5173/. Leave all three VITE settings unset to see the synthetic account and scene selectors. Keep both servers on loopback. The server at port 4100 only supports selected reads. Scene time is fixed, refreshing reloads a snapshot, and switching users resets local selection. Practice confirmations validate the forms locally without sending a write. The mock has no events. Warehouse history uses the real events endpoint only when configured.

### Saving changes

Configured sessions can record intake, enter signed corrections, pause or resume dispatch, and create, edit or cancel eligible shelter requests. Review all quantities, references and cutoff times before confirming. Do not include personal data in reasons.

Warehouse staff review the server's ordered allocation and skipped requests. A change of warehouse version or expiration invalidates approval. The warehouse can release a reservation back to the queue before pickup. Volunteers confirm capacity to claim one trip and may withdraw before pickup. Warehouse staff enter the physical trip label and driver reference independently. Stop if either differs, the hold has expired, the board is stale or the outcome is unknown.

### After pickup

- The driver, warehouse or receiving shelter can report a change in transit. Stop the handoff and contact dispatch. The same load stays with the driver. A cutoff blocks receipt even before the expiry worker updates the trip.
- During review, the warehouse confirms the intact count and shelter agreement to resume. For a reroute, staff must contact the first eligible destination from the server and confirm the complete quantity. Use the authorized dispatch directory for contact details absent from the board. Never select a lower-ranked order locally.
- The stopped driver must accept the current route after a resume or reroute. Only the currently linked shelter can receive after acknowledgment. Check the physical label and enter the count independently. Review the quantity before confirming. Keep the server event ID as the receipt.
- If the load must come back, start a return from review. Warehouse staff verify the physical label and usable count at the gate. Damage or a count difference opens an incident report instead of a handoff. Confirm the report. An open return incident blocks stock credit and needs physical reconciliation. There is no API operation for clearing that incident.

The browser saves one unresolved action in tab storage before sending, scoped to the API, signed-in subject, role, site and actor. This includes the request body and key, without directions or an access token. If the record or deadline changes during session renewal, the client can stop a new action before transmission. Review the refreshed board before starting again.

If the outcome is unknown, keep the tab open, reconnect, sign in again if needed, then use **Retry same request**. This can execute the original command if it never arrived. A stopped retry leaves the original intent pending. Never submit a replacement while the outcome is uncertain. Tab closure or clearing site data can lose local recovery. Verify against dispatch records in that case, on a key conflict, or after the seven-day replay limit. Resolve pending actions before D resets a run. Start each new namespace in a fresh browser context.

### Review walkthrough

1. Start with Warehouse and Needs review. Find BR-101 by shelter, driver or ID. Check the 20 blankets out, issue, driver, revision and next candidate. Search for a missing ID, clear filters using Enter and open a request. The incoming filter covers physical returns. New donations will be stock entries.
2. Switch to Waiting for the allocation preview. The server supplies the proposed list and reasons. Site IDs are shown where no authorized trip supplies a shelter name.
3. On Volunteer 01 compare Reserved, Claimed, Picked up, Needs review, Rerouted and Acknowledged. Verify the change from coarse areas to pickup, the stop instruction and the return of directions only after acknowledgment. Check Volunteer 02 has no access to the holder's trip.
4. On Rerouted compare North Shelter and River Shelter. North has a canceled request without a trip link. River has the incoming trip. Check Delivered, then use the keyboard at 360px and 1366px. Stop the mock, refresh, check the warning and hidden directions, restart it and refresh.
5. Practice the dispatch sequence with Warehouse → Waiting → Approve allocation. Review and confirm, then open the Reserved sample. Choose Volunteer 01, confirm capacity and open the Claimed sample. Switch to Warehouse, choose Verify pickup and enter BR-101 and V01. Confirm and open the Picked up sample.
6. At North Shelter report an issue. Open Needs review, switch to Warehouse and confirm River's capacity in the reroute form. Inspect the Rerouted view as North, then River. Select Volunteer 01, accept the route while stopped, open Acknowledged and switch to River. Enter BR-101 with 19 to review an incident, then compare the full count of 20. Confirmations here only open practice examples.
7. From Needs review try Resume delivery or Start return. In Returning, compare 20 intact units to a damaged or incomplete load. In Return incident, ordinary check-in is unavailable. Resumed, Resume accepted, Returning, Return incident and Returned are independent frontend-only variations on the read-only examples. No practice view updates a balance, creates a real event or resolves an incident.

### Optional browser regression check

With the loopback Vite server on port 5173, a local Chrome installation and Playwright available to Node, run `node web/tests/browser.cjs` from the root. Leave the three live settings unset. This optional check uses the host's [Playwright](https://www.npmjs.com/package/playwright) (tested with 1.62.1, Apache-2.0, unmodified). It is separate from the offline npm test suite and adds no runtime dependency.

Inside the test page only, a fixture mounts the actual console with a test identity and intercepted HTTP replies. The suite compares all 17 outgoing operations to the routes and request fields in `shared/openapi.json`, including required fields, types, bounds, dates, UUID keys and the ordered winner list. Checks cover lost stock and delivery responses with same-key recovery, queue changes, expired previews, a losing claim, reopening, offline pickup, former-site restrictions, stale reroutes, route acceptance, count mismatches, a competing report response and intact and damaged returns. No actual sign-in, cloud write, competing clients, worker run or domain decision is exercised.

With both loopback servers running, `node web/tests/practice.cjs` rehearses the sample selector workflow at 360 px and blocks all writes. It verifies the displayed fictional balances after delivery.

For an isolated Chrome check, run `node web/tests/production.cjs` with the same host tools. It builds in memory, intercepts every request and writes synthetic screenshots to ignored `web/test-results/`. It checks the unconfigured gate and real SDK signed-out view. A separate test build substitutes authentication responses and API reads to exercise the protected screens. No team endpoint or account is needed.

### Deployment configuration for D

Use the public settings in .env.example at build time. Set VITE_API_URL to the HTTPS origin without /api or a stage path. Supply the invited user pool and public client IDs. Production without configuration shows a setup message. Do not put credentials or client secrets in a Vite variable. Serve only dist/. The hash selects a section, never a role. Membership comes from /me and the API must enforce permissions on every request. Access tokens travel only in the Authorization header to the configured origin. Cognito storage is scoped to the browser tab. No service worker or persistent board cache is used.

Use `npm --prefix=web run build:live` for a configured release. It requires all three public settings. The ordinary build permits all three to be absent for offline CI. Both builds reject partial settings, reserved example hosts, development mode and practice modules in the output. Both generate `dist/THIRD_PARTY_LICENSES.md` and copy the font notices. A failed build can leave an earlier dist on disk. Publish only the output of a successful configured build after team review. Run T01–T18 against the deployed stack and record the tested revision with the results.

Live reads poll every 10 seconds or 5 seconds with open trips while visible. Focus, reconnect and manual refresh recheck membership and the board. Failures, offline state or age over 15 seconds block directions and actions. Times display in India Standard Time. Sign-in supports an invited account and first-login password change. Confirm any additional challenges with D. If a session check fails, reconnect and retry. Interrupted sign-out is retried on reload. Verify the sign-in screen before leaving a shared device.

### Direct dependencies and credits

Package versions are from package-lock.json. All packages and fonts are unmodified. Transitive versions, registry URLs and integrity values are in the lockfile.

| Package | Version | License |
| --- | --- | --- |
| [react](https://www.npmjs.com/package/react) and [react-dom](https://www.npmjs.com/package/react-dom) | 19.3.1 | MIT |
| [aws-amplify](https://www.npmjs.com/package/aws-amplify) | 6.22.3 | Apache-2.0 |
| [vite](https://www.npmjs.com/package/vite) | 8.4.4 | MIT |
| [typescript](https://www.npmjs.com/package/typescript) | 5.9.3 | Apache-2.0 |
| [@types/react](https://www.npmjs.com/package/@types/react) | 19.3.4 | MIT |
| [@types/react-dom](https://www.npmjs.com/package/@types/react-dom) | 19.3.0 | MIT |

[IBM Plex Sans](https://fonts.google.com/specimen/IBM+Plex+Sans) and [IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Mono) are local Latin WOFF2 assets under SIL OFL 1.1. See public/fonts for both notices. The original winter illustration and line icons were adapted from the approved Field Ledger study. The app has no runtime dependency on the study.
