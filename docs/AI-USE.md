# AI assistance

OpenAI ChatGPT assisted with the v4 requirements, architecture, contracts, synthetic fixtures, checks and work allocation. Anthropic Claude provided the Member D execution guide and instructions. OpenAI ChatGPT / Codex generated and revised the Member D CDK infrastructure, AWS CLI checks, SDK scripts, local tests and release notes.

Anthropic Claude also merged the Role D package onto the integrated main branch, fixed three integration mismatches (CORS header exposure, QA event matching against the API's timeline field, and the live web build in the publisher), regenerated the dependency credits, and drafted the submission write-up and demo script. At the owner's request, Claude in Chrome created the monthly 5 USD cost budget in the AWS console. No other AWS action was taken by Claude.

The D package uses synthetic offline tests. A person must review permissions, cost, role mapping and the actual deployed results before release. Human approval and live AWS validation are pending. No manual verification is claimed here.

Other members, as stated in this repository: the starter contract, fixtures and local checks were assisted by ChatGPT (OpenAI). The domain (Member B) and API (Member C) READMEs each disclose OpenAI Codex for implementation, tests and documentation. The web README (Member A) has no AI-use statement, so Hariom Gupta must confirm the tools used before submission. Include all tools actually used, including autocomplete and review assistants, in the submitted write-up.

The independent package also includes a local DynamoDB transaction probe, smoke-test adapters and an offline report generated with OpenAI ChatGPT / Codex. Scripted tests are marked as such. The locally observed database probes are separate from any evidence of the deployed product.
