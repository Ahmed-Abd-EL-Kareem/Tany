# /step - run one project step

1. Ask which step (for example 1.4). Read phases/phase-N.md for it.
2. Check `.env`: if any required environment variable for this step or its tests is empty or missing, STOP and tell the owner to enter the value in `.env` before proceeding.
3. Use the elephant-goldfish skill to write the plan (including the `.env` verification). Output the plan only.
4. STOP and wait for the owner to approve.
5. After approval implement, using typescript-lsp and code-simplifier.
6. Write unit tests, run lint, typecheck, tests.
7. Use code-review on the diff; fix blocking issues; re-run checks.
8. Update OpenAPI, commit, and send the step report.
