# Blanket Run • v4.0 team starter

Build a winter dispatch app for one NGO warehouse and up to 20 shelters. A warehouse reserves a whole order. A driver claims its trip. A receiving shelter confirms the counted delivery. The route can change while the same driver holds the load.

This baseline supplies API contracts, read-only synthetic screens, test inputs and merge checks. It has no live warehouse, sign-in, AWS stack or passing product tests. Replace this introduction with an accurate release description before submitting.

## First run

Use Node.js 24. No package installation is required to inspect the baseline.

    node tools/check.mjs
    node tools/mock.mjs

Try http://127.0.0.1:4100/api/board?scene=rerouted&as=V01 in a browser. This fixture server binds only to the local machine. Use a separate adapter for local development. Never send real credentials to it. Never deploy this adapter. The actual API takes no role or scene query parameter.

- Scenes in order are waiting, reserved, claimed, picked, review, rerouted, acknowledged and delivered. These snapshots use a fixed clock. Display their serverTime during design. Seed real demo deadlines relative to the current server clock.
- Board wh.version values start after orders and intake have been seeded. They are examples of snapshot versions, independent of the counters in any live run.
- W is warehouse, N is North Shelter, R is River Shelter, V01 wins and V02 loses in the illustration. Real races can have any winner.
- Available mock GETs are /api/me, /api/board and visible /api/orders/N, /api/orders/R or /api/trips/BR-101. Use W with /api/allocation-preview?scene=waiting or /api/trips/BR-101/candidates?scene=review. All writes receive 405. The live service must implement the full contract. A live driverRef is an opaque alias. The slot and actor identity are always server-derived.
- shared/openapi.json is OpenAPI 3.1.0. shared/contract.ts defines payloads and the pure TypeScript boundary. The business guards in the companion TRD apply even when a field is optional in JSON Schema.
- Each package owns package.json, package-lock.json, tests and a build script. Use npm --prefix <folder> ci, npm --prefix <folder> test and npm --prefix <folder> run build from the root. No workspace manager or root lockfile. Only shared types and the domain module cross package boundaries.
- CI checks installed packages. The starting domain/index.ts throws on purpose until its owner implements it. The release file check is node tools/check.mjs --release after all builds. A green check on this initial commit proves only fixture consistency.

## Required before sharing a finished release

Document setup, test commands, actual behavior, AWS evidence, limitations, dependencies and AI use. Credit contributors and permitted third-party sources. No secrets, access tokens, real destinations or identifiable shelter residents. Supply working links and only results actually observed. No pre-event project code or rewritten history.

Starter provenance: ChatGPT (OpenAI) assisted with planning, the contract, fixtures and local checks. Keep an accurate log of subsequent AI contributions. Synthetic examples are for development only.
