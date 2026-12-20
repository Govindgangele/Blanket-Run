# Release and review

## PR for Member A to review

Title — Add the Blanket Run demo stack, isolated acceptance runs and release checks

Scope — Only the platform, QA and documentation paths. Validate the JWT routes, IAM boundaries, Amplify build, actor fields, replay behavior and log redaction. Local tests use temporary handlers and synthetic states. No live evidence accompanies this change.

B merges before C. C builds both handlers with the real domain. A integrates the hosted client. D integrates last. Fetch main, merge it into the feature branch only after review and rerun checks. No history rewriting. If shared files differ, agree on a contract-only change with affected owners. Keep the source commit used to deploy separate from the later evidence commit.

## Before submission

- [ ] Confirm each of the four members is at least 18, enrolled at a university in India, personally registered on WeMakeDevs and the tour, checked in to Winter Hacks, on one team and verified with AWS Builder Center. Check profile requirements privately. Prize exclusions and Amazon fast-track criteria are separate. Check pre-event verification for the latter. Neither eligibility nor an interview is promised.
- [ ] Confirm original event-window work, authentic history, winter relevance, participant conduct, consent, IP, attributions and applicable licenses. Review dependencies and AI disclosures across all four PRs. Exclude sensitive data, registration proof, credentials and private guides.
- [ ] Start from a clean clone. Install, test and build domain, api, web, infra and qa individually. Run the baseline, real domain ranking and C release. Smoke test the signed-in UI. Confirm one sanitized AWS trace, physical custody and the real deployed source SHA. Read all 18 expected outcomes in qa/test-plan.json. Record any unverified cases honestly.
- [ ] The repo owner must review visibility and secret history before making the submission repo public. Verify signed-out access to the repository and to the public or unlisted YouTube video. Target 2:45 and stay strictly under 3 minutes. Show the NGO coordinator, actual AWS calls, contention, a blocked stale receipt, driver acknowledgment and a single counted delivery. Hide private details.
- [ ] Provide the problem, implementation, actual AWS role, limitations, measured results, AI tools and credits in the short write-up. A designated person submits once before the deadline on the Winter Hacks form. Keep confirmation privately. No publication, visibility change or submission is automated.

[Event](https://www.wemakedevs.org/aws/winter) · [Winter rules](https://www.wemakedevs.org/aws/winter/rules) · [Tour rules](https://www.wemakedevs.org/aws/rules) · [Conduct](https://www.wemakedevs.org/coc)
