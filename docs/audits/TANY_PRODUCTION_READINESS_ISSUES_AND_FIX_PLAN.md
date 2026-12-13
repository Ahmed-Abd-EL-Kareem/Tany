# Tany — Production Readiness Issues & Fix Plan

**Repository:** [Ahmed-Abd-EL-Kareem/Tany](https://github.com/Ahmed-Abd-EL-Kareem/Tany)  
**Audit reference:** `main` at `e36dff625b5ab00ab99876e9f61ea93cf07c5213`  
**Audit date:** 26 November 2026  
**Status:** Source-code review completed; remediation not started  

> This document records findings from a remote review of the repository and the GitHub Actions status available during that review. It is a repair plan, not a claim that the listed changes have already been implemented. Verify each issue against the current branch before changing code, because the repository may have changed since the audit commit.

## 1. Executive summary

Tany has a substantial modular-monolith backend and its latest inspected CI run passed formatting, linting, TypeScript type-checking, production build, OpenAPI initialization, unit tests, database migrations, integration tests, and Docker image building.

However, the review identified important gaps in:

1. Tenant and branch authorization fail-closed behavior.
2. Employee profile and daily stamp-limit enforcement.
3. Campaign dispatch reliability and duplicate prevention.
4. Recovery of abandoned PostgreSQL background jobs.
5. Production behavior of fake Wallet and storage providers.
6. WhatsApp delivery semantics and provider capabilities.
7. Deployment workflow validation, health verification, backup, and rollback.

**Recommended order:** fix tenant authorization first, repair and validate deployment automation second, then harden background processing and external integrations. Do not onboard production merchants until the P1 security and reliability items have been resolved and tested.

## 2. CI and verification baseline

### Latest inspected CI run

The GitHub Actions CI run for commit `e36dff625b5ab00ab99876e9f61ea93cf07c5213` completed successfully. The available job details showed these steps passing:

- `npm ci`
- Prettier format check
- ESLint
- TypeScript type-check
- Production build
- OpenAPI / app initialization
- Unit tests
- Database migrations
- Integration tests
- Docker image build

Run: <https://github.com/Ahmed-Abd-EL-Kareem/Tany/actions/runs/45832041790>

### Deployment workflow

The separate Deploy workflow for the same commit was reported as **failed**. Job details and the exact failure log were not available in the information retrieved during the audit. Therefore, the deployment findings below are source-level risks and likely causes to investigate, not a confirmed explanation of that run's failure.

Run: <https://github.com/Ahmed-Abd-EL-Kareem/Tany/actions/runs/45832039853>

### Verification limitations

The review inspected repository files and GitHub Actions metadata. It did not execute the repository against the owner's actual Neon, Upstash, Cloudinary, Google Wallet, Resend/Brevo, Meta, Render, or production VM accounts. Real credential validity, provider permissions, live webhook delivery, and production deployment behavior remain unverified.

---

## 3. Issue register

Priority definitions:

- **P0 — Release blocker:** must be fixed before a production release or real merchant data is used.
- **P1 — High:** serious authorization, data integrity, or reliability issue; fix before production onboarding.
- **P2 — Medium:** important operational or integration gap; resolve before enabling the affected feature in production.
- **P3 — Follow-up:** quality, observability, or maintainability improvement.

### TNY-001 — Business suspension lookup can fail open

**Priority:** P1  
**Area:** Authentication / tenant authorization  
**File:** `src/middleware/auth.ts`  
**Relevant function:** `resolveTenantContext()`

**Observed behavior**

The business suspension query is wrapped in a `try/catch` that rethrows only `BusinessSuspendedError`. Other database errors are swallowed. If the lookup fails, request processing can continue without a confirmed business status. The code also does not explicitly reject a missing business record in this check.

**Risk**

A temporary database or query failure can bypass a security decision. A nonexistent or invalid tenant should not be treated as an active tenant.

**Required fix**

- Remove the fail-open catch behavior.
- Explicitly reject a missing business record.
- Reject suspended businesses and revoke the relevant session according to the existing policy.
- Propagate database errors to the normal error handler; do not continue the request.
- Keep superadmin access as an explicit, separately tested policy.

**Tests / acceptance criteria**

- Active business: request proceeds.
- Suspended business: request is rejected and session revocation behavior is verified.
- Missing business: request is rejected.
- Database lookup failure: request is rejected; downstream handler is not called.
- Superadmin behavior is explicitly tested and does not accidentally bypass unrelated checks.

### TNY-002 — Missing staff-profile lookup can grant excessive branch scope

**Priority:** P1  
**Area:** Authentication / branch authorization  
**File:** `src/middleware/auth.ts`  
**Relevant function:** `resolveTenantContext()`

**Observed behavior**

The staff-profile query is inside a broad catch. If the query fails or no profile is found, the middleware falls back to retrieving all active branches for the business. This fallback is unsafe for manager and employee roles because it can turn a missing or failed staff lookup into wider branch access.

**Risk**

A manager or employee could receive branch scope beyond their assignment. A database failure must never increase a user's permissions.

**Required fix**

- Do not use a business-wide branch fallback for manager or employee roles.
- Require an active staff profile for roles that depend on one.
- Treat a missing profile as access denied.
- Treat staff-profile database errors as request failures, not as a reason to grant more access.
- Resolve all-branch access only through the explicit owner/superadmin policy.

**Tests / acceptance criteria**

- Manager receives only assigned branch IDs.
- Employee receives only assigned branch IDs.
- Inactive staff profile is denied.
- Missing staff profile is denied.
- Staff-profile database error is denied / fails the request.
- Owner and superadmin behavior is covered separately.

### TNY-003 — Empty branch list bypasses stamp branch check

**Priority:** P1  
**Area:** Stamps / branch authorization  
**File:** `src/modules/stamps/service.ts`  
**Relevant function:** `issueStamps()`; inspect redemption and other branch-scoped operations too.

**Observed behavior**

The branch check only rejects a non-owner when `context.branchIds.length > 0` and the requested branch is not present. If `branchIds` is empty, the rejection condition is skipped.

**Risk**

An employee or manager with no assigned branches may be able to stamp at any active branch in the business.

**Required fix**

- For non-owner and non-superadmin users, require `context.branchIds.includes(input.branchId)` unconditionally.
- An empty branch list must mean no branch access.
- Apply the same strict rule to redemption, voiding, and any other branch-scoped operation.
- Review whether branch scope must also be enforced inside repository transactions as defense in depth.

**Tests / acceptance criteria**

- Empty branch list cannot stamp or redeem at any branch.
- Assigned branch is allowed.
- Unassigned branch is rejected.
- Owner and superadmin allowed behavior follows explicit policy.
- Regression tests cover both stamp and redemption paths.

### TNY-004 — Employee daily stamp limit is skipped when staff profile is missing

**Priority:** P1  
**Area:** Stamps / staff authorization  
**File:** `src/modules/stamps/service.ts`  
**Relevant function:** `issueStamps()`

**Observed behavior**

The daily stamp-limit check runs only when `getStaffByUserId()` returns a profile. A missing profile does not stop the operation.

**Risk**

An employee can potentially continue stamping without the daily limit being enforced if their staff profile is missing or unexpectedly unavailable.

**Required fix**

- Require a valid, active staff profile for employee/manager stamp operations.
- Deny the operation if the profile is missing.
- Do not treat a profile lookup error as permission to continue.
- Keep owner/superadmin exceptions explicit.

**Tests / acceptance criteria**

- Profile found and below limit: allowed.
- Limit reached or exceeded: denied.
- Missing profile: denied.
- Profile lookup error: fails closed.
- Owner/superadmin exception is tested independently.

### TNY-005 — Daily stamp limit uses UTC midnight instead of business timezone

**Priority:** P2  
**Area:** Stamps / business settings  
**File:** `src/modules/stamps/service.ts`

**Observed behavior**

The start of the daily counting window is calculated with `setUTCHours(0, 0, 0, 0)`.

**Risk**

The business's definition of a day may differ from UTC. For Egyptian businesses, a local `Africa/Cairo` day boundary is generally expected. Incorrect boundaries can make daily staff limits inconsistent around midnight.

**Required fix**

- Define a business timezone policy (default `Africa/Cairo` if that is the product decision).
- Store or configure the business timezone explicitly if businesses may operate elsewhere.
- Compute the daily reporting window from that timezone and convert its boundaries to UTC for database queries.
- Avoid relying on the server's local timezone.

**Tests / acceptance criteria**

- Test local midnight boundaries and daylight-saving behavior where relevant.
- Verify records just before and after business-local midnight are counted correctly.
- Verify different business timezones if the product supports them.

### TNY-006 — Campaign queue failures can leave campaigns stuck in `sending`

**Priority:** P1  
**Area:** Campaigns / background processing  
**Files:**

- `src/modules/campaigns/service.ts`
- `src/modules/campaigns/worker.ts`
- `src/platform/job-runner.ts`

**Observed behavior**

`queueRecipients()` creates pending recipient records, updates the campaign to `sending`, and then calls `worker.enqueue()`. The worker's `enqueue()` returns `void`; for non-memory backends it catches and logs queue insertion errors rather than returning a failure to the caller. The database writes and job enqueue are not one atomic operation.

**Risk**

If queue insertion fails after the campaign is marked as `sending`, recipient rows can remain pending without a reliably scheduled worker. The campaign can appear active while no messages are being processed.

**Required fix**

- Introduce a transactional outbox or another durable enqueue strategy.
- Create recipient rows, campaign state changes, and an outbox event in one PostgreSQL transaction.
- Have a dispatcher publish outbox events to the configured queue and mark them delivered only after success.
- Make enqueue outcomes observable to callers and monitoring.
- Add reconciliation for campaigns in `sending` with pending recipients but no active job.

**Tests / acceptance criteria**

- Database transaction rollback leaves neither partial campaign state nor partial outbox state.
- Queue outage does not lose the campaign; outbox event remains retryable.
- Campaign can recover after dispatcher restart.
- A campaign cannot remain indefinitely in `sending` without an active or recoverable processing record.

### TNY-007 — Campaign recipients are not atomically claimed before sending

**Priority:** P1  
**Area:** Campaigns / duplicate delivery  
**Files:**

- `src/modules/campaigns/worker.ts`
- `src/modules/campaigns/repository.ts`
- `src/db/schema/campaigns.ts`

**Observed behavior**

The worker lists pending/failed recipient rows and checks whether a row is already marked `sent`. The review did not find an atomic claim transition before the external provider is called.

**Risk**

Two worker processes can read the same pending recipient before either records success, creating a duplicate-delivery risk.

**Required fix**

- Add an explicit `processing` status and claim recipients atomically.
- Use a transaction with row locking (`FOR UPDATE SKIP LOCKED`) or a conditional update that succeeds for only one worker.
- Add a lease timestamp / expiry and recovery path for crashed workers.
- Keep delivery idempotency keys where the provider supports them; do not assume provider calls are exactly-once.
- Ensure failed retries cannot race with active attempts.

**Tests / acceptance criteria**

- Two concurrent workers cannot claim the same send row.
- A claimed row becomes `sent` or `failed` according to the result.
- Expired processing leases can be recovered.
- A previously sent row is never sent again by a retry.

### TNY-008 — PostgreSQL jobs can remain stuck in `processing` after a crash

**Priority:** P1  
**Area:** Background jobs  
**File:** `src/platform/job-runner.ts`  
**Related schema:** `src/db/schema/jobs.ts`

**Observed behavior**

The PostgreSQL runner claims `pending` jobs and changes them to `processing` with `lockedAt`. The inspected claim query selected only `pending` jobs. No stale-lock recovery mechanism was identified in the reviewed implementation.

**Risk**

A process crash after claim can leave a job permanently in `processing`, so it will not be picked up by the normal pending-job poller.

**Required fix**

- Add a lease/visibility timeout for processing jobs.
- Periodically recover jobs whose lease expired, subject to attempt limits.
- Add lock renewal for long-running jobs where required.
- Record the last worker / lease metadata if useful for diagnostics.
- Ensure recovery is safe with multiple application instances.
- Add a failed-job inspection or dead-letter mechanism.

**Tests / acceptance criteria**

- Expired processing job returns to retryable state or becomes failed when attempts are exhausted.
- Non-expired processing job is not reclaimed.
- Multiple pollers do not recover the same job simultaneously.
- Long-running job can renew its lease.

### TNY-009 — Production configuration permits the in-memory job backend

**Priority:** P1  
**Area:** Runtime configuration  
**Files:**

- `src/config/env.ts`
- `.env.example`
- `render.yaml`

**Observed behavior**

`JOB_RUNNER_BACKEND` defaults to `memory`, and the production environment refinement does not appear to reject that value. The Render manifest uses `postgres`, but other deployments can accidentally start with the in-memory backend.

**Risk**

In-memory jobs are process-local and are lost on restart; they are also not coordinated across multiple replicas.

**Required fix**

- Reject `JOB_RUNNER_BACKEND=memory` when `NODE_ENV=production`.
- Require `postgres` or `qstash` in production, based on the selected deployment architecture.
- Validate all required QStash variables when that backend is selected.
- Add a startup configuration test for production.

**Tests / acceptance criteria**

- Production + memory backend fails environment validation.
- Production + postgres backend is accepted.
- Production + qstash is accepted only with all required credentials and a valid callback base URL.

### TNY-010 — Fake Google Wallet client can be selected in production

**Priority:** P1  
**Area:** Google Wallet integration  
**Files:**

- `src/modules/wallet/index.ts`
- `src/modules/wallet/config.ts`

**Observed behavior**

When wallet credentials are missing or configuration parsing fails, `getWalletClient()` falls back to `FakeWalletClient`.

**Risk**

Production flows may appear successful while no real Google Wallet operation occurred.

**Required fix**

- Keep `FakeWalletClient` for tests and explicitly selected local development only.
- In production, validate required wallet configuration at startup if Wallet is enabled.
- If Wallet is optional, expose an explicit disabled/unavailable state and return a clear integration error for Wallet actions.
- Do not silently convert invalid production configuration into a fake success.
- Add a health or readiness check for Wallet configuration without exposing secrets.

**Tests / acceptance criteria**

- Test environment can use fake client.
- Development can use fake client only through explicit configuration or documented fallback.
- Production with Wallet enabled and missing/invalid credentials fails readiness or rejects Wallet operations.
- Production never reports fake pass creation as a real Google Wallet success.

### TNY-011 — Fake storage can return Cloudinary-looking URLs in production

**Priority:** P1  
**Area:** File storage / branding  
**Files:**

- `src/platform/storage.ts`
- `src/modules/brand/service.ts`

**Observed behavior**

`resolveStorageService()` returns `FakeStorageService` when Cloudinary credentials are missing, including in non-test environments. The fake service returns URLs under a fake Cloudinary-looking hostname.

**Risk**

A production upload can appear successful even though the asset was never stored in the real provider.

**Required fix**

- Use fake storage only in tests or explicit local-development mode.
- In production, require Cloudinary when file uploads are enabled.
- Fail clearly if production storage credentials are missing or invalid.
- Consider adding a startup readiness check and a real upload integration smoke test.

**Tests / acceptance criteria**

- Test environment uses fake storage.
- Development fallback is explicit and documented.
- Production without required credentials does not return a fake URL.
- A real upload is retrievable from the returned secure URL.

### TNY-012 — Manual WhatsApp provider reports a message as sent before the user sends it

**Priority:** P1  
**Area:** Messaging / campaign delivery semantics  
**Files:**

- `src/modules/messaging/providers/manual.ts`
- `src/modules/campaigns/worker.ts`
- `src/modules/campaigns/repository.ts`
- `src/db/schema/messaging.ts` and/or campaign send schema

**Observed behavior**

The manual provider returns `success: true` while producing a `wa.me` link. The campaign worker treats `success: true` as successful delivery and can mark the recipient as `sent` even though a person still needs to open WhatsApp and submit the message.

**Risk**

Campaign metrics and merchant-facing delivery status can be false or misleading.

**Required fix**

- Represent manual delivery as `awaiting_manual_action` (or an equivalent explicit state).
- Return the WhatsApp link to the authorized dashboard/user.
- Do not increment successful-delivery counts until an actual send is confirmed by an appropriate mechanism.
- Document that a generated link is not delivery confirmation.

**Tests / acceptance criteria**

- Manual provider creates a link but does not report delivered/sent.
- Campaign counters distinguish awaiting action from sent and failed.
- Dashboard/API response exposes the action link only to authorized users.

### TNY-013 — WhatsApp Cloud API supports only text messages

**Priority:** P2  
**Area:** Messaging integration  
**File:** `src/modules/messaging/providers/cloudapi.ts`

**Observed behavior**

The provider sends a `type: 'text'` payload. The reviewed implementation does not include an approved template-message request model or delivery-status webhook handling.

**Risk**

Business-initiated re-engagement campaigns may not be deliverable outside the permitted customer-service window using free-form text. The platform also cannot reliably distinguish accepted, delivered, read, and failed outcomes from a synchronous API response alone.

**Required fix**

- Add a validated template-message model: template name, language, components, and parameter values.
- Preserve the current free-form text path only for eligible conversations.
- Add webhook verification and handling for message status updates.
- Persist provider message IDs and status transitions.
- Add provider error classification and retry rules.
- Verify the currently supported Meta Graph API version and payload requirements against official documentation before upgrading the version currently pinned in code.

**Tests / acceptance criteria**

- Valid template payload is formatted correctly.
- Invalid/missing template parameters are rejected before calling Meta.
- Webhook signatures/verification are tested according to the selected Meta webhook scheme.
- Duplicate webhooks are idempotent.
- API acceptance is not misrepresented as final delivery.

### TNY-014 — Provider named Baileys is actually a WAHA bridge / simulator

**Priority:** P2  
**Area:** Messaging provider naming and configuration  
**Files:**

- `src/modules/messaging/providers/baileys.ts`
- `src/modules/messaging/factory.ts`
- `src/modules/messaging/types.ts`
- `package.json`

**Observed behavior**

`BaileysMessagingProvider` calls a WAHA `/api/sendText` endpoint when configured and otherwise simulates delivery. The reviewed dependency manifest does not include the Baileys package itself.

**Risk**

The class name and product documentation can imply a direct Baileys implementation when the current implementation is a WAHA bridge/simulator.

**Required fix**

- Rename the provider to describe what it actually does (for example, `WahaDevelopmentProvider`).
- Keep unofficial WhatsApp automation restricted to non-production environments.
- If direct Baileys is genuinely required, implement it as a separate provider with its own dependency, lifecycle, session handling, and tests.
- Do not report simulated dispatch as real provider delivery.

**Tests / acceptance criteria**

- Factory chooses the correct provider for each configuration.
- Production cannot instantiate unofficial automation.
- Simulated mode is explicitly identifiable in API results/logs.

### TNY-015 — Deployment workflow has a secrets-context conditional risk

**Priority:** P0/P1 pending workflow validation  
**Area:** CI/CD  
**File:** `.github/workflows/deploy.yml`

**Observed behavior**

A step-level `if` expression accesses `secrets.NEON_API_KEY` and `secrets.NEON_PROJECT_ID` directly. GitHub Actions does not permit the `secrets` context in `if` expressions.

**Risk**

The workflow can fail validation or execution before reaching the migration/deployment jobs. This is a likely source-level cause to check against the failed run, but the exact failed-run logs were unavailable during the audit.

**Required fix**

- Expose the needed secrets as step-level `env` values.
- Check the `env` context in the step condition.
- Keep secret values out of shell output and logs.
- Run workflow lint/validation and a safe dry run after the change.

**Tests / acceptance criteria**

- GitHub accepts the workflow file.
- Dry-run workflow completes without production secrets.
- Live migration step runs only when its required secret configuration is present.

### TNY-016 — Production rollback may inspect the wrong container name

**Priority:** P1  
**Area:** Deployment / rollback  
**Files:**

- `.github/workflows/deploy.yml`
- `docker-compose.prod.yml`

**Observed behavior**

The deploy script inspects `tany-api-api-1`, while the production Compose project is named `tany-prod` and defines an `api` service. Without an explicit `container_name`, the expected Compose-generated name is likely different.

**Risk**

The previous image may not be captured, leaving the automatic rollback path without a valid previous image reference.

**Required fix**

- Query the container ID using `docker compose -f docker-compose.prod.yml ps -q api`.
- Handle an empty container ID explicitly for first deployment.
- Capture the actual image digest/tag before replacing the service.
- Verify rollback restores the previous image and becomes healthy.

**Tests / acceptance criteria**

- Test container lookup against the actual Compose project.
- Test first deployment when no previous container exists.
- Test rollback after an intentionally failing candidate health check.

### TNY-017 — Staging deployment can be reported as successful when no deploy occurred

**Priority:** P1  
**Area:** Deployment / release reporting  
**File:** `.github/workflows/deploy.yml`

**Observed behavior**

When the Render deploy hook secret is missing, the staging step prints a message and exits with status 0.

**Risk**

The workflow can appear successful despite skipping the actual staging deployment.

**Required fix**

- Fail the staging deployment when a deploy is required but the hook is missing, or mark the deployment explicitly as skipped and ensure the overall workflow cannot claim that deployment succeeded.
- Require a health URL and verify the deployed revision, not just a generic health endpoint.
- Distinguish build success from deployment success in workflow summaries.

**Tests / acceptance criteria**

- Missing required deploy hook is visibly failed or explicitly skipped.
- Successful deploy must be followed by a successful health check.
- Health-check timeout or wrong revision fails the workflow.

### TNY-018 — Neon recovery branch creation failure is ignored

**Priority:** P1  
**Area:** Database migration safety  
**File:** `.github/workflows/deploy.yml`

**Observed behavior**

The Neon recovery-branch creation command ends in `|| true`.

**Risk**

A migration can continue even if the intended recovery branch was not created.

**Required fix**

- Make recovery-branch creation a required production precondition, unless an explicitly approved alternative backup strategy is used.
- Verify that the branch exists and points to the expected parent before migration.
- Record the recovery branch name in the workflow summary.
- Do not print credentials.

**Tests / acceptance criteria**

- Recovery branch creation failure blocks production migration.
- Successful branch creation is verified before migration proceeds.
- Dry-run mode clearly states that no real backup was created.

### TNY-019 — Docker runtime Node version differs from CI Node version

**Priority:** P2  
**Area:** Build/runtime consistency  
**Files:**

- `Dockerfile`
- `.github/workflows/ci.yml`
- `.github/workflows/deploy.yml`

**Observed behavior**

The Dockerfile uses Node 20, while the inspected CI workflows use Node 22.

**Risk**

Build and runtime behavior may differ, particularly when dependencies or platform APIs require newer Node versions.

**Required fix**

- Select one supported Node LTS/runtime version for CI and Docker.
- Align builder and runner base images.
- Rebuild the image and run a container smoke test using that exact runtime.

**Tests / acceptance criteria**

- CI, Docker builder, and Docker runner use the chosen Node major version.
- Docker image builds and starts successfully.
- `/api/v1/health` works inside the built container.

### TNY-020 — Better Auth organization roles and application roles need a documented source of truth

**Priority:** P2  
**Area:** Authentication / role model  
**Files:**

- `src/modules/auth/config.ts`
- `src/modules/auth/roles.ts`
- `src/middleware/auth.ts`
- `src/db/schema/auth.ts`
- `src/db/schema/staff.ts`

**Observed behavior**

Better Auth organization membership roles (`owner`, organization plugin defaults, and admin plugin roles) coexist with the application's `ShopRole` / `staff_profiles` role model. The current registration and staff workflows write membership role values directly.

**Risk**

Role changes can drift if different endpoints or plugins treat membership role, platform role, and staff profile role as separate authorities without a clear precedence rule.

**Required fix**

- Document the authoritative source for platform roles, organization membership roles, and staff-specific branch assignments.
- Define allowed role transitions and synchronization rules.
- Ensure role changes are atomic across every table that must remain synchronized.
- Avoid relying only on frontend role checks.
- Keep superadmin platform privileges distinct from merchant membership roles.

**Tests / acceptance criteria**

- Role changes update all required records atomically.
- A downgraded or deactivated user loses access immediately, including existing sessions where policy requires it.
- Cross-tenant and cross-role authorization tests cover owner, manager, employee, and superadmin.

---

## 4. Remediation roadmap

The following batches are intentionally ordered by risk. Complete and review each batch before proceeding to the next. Avoid mixing unrelated schema, authorization, and deployment changes in one large pull request.

### Batch 0 — Establish a reproducible baseline

**Goal:** make sure fixes target the current repository state and can be verified.

Tasks:

1. Confirm the target branch and current commit SHA.
2. Create `fix/production-readiness` from the current `main`.
3. Run the full local checks using the same Node version as CI.
4. Start PostgreSQL and Redis test services with the repository's test Compose profile.
5. Re-run unit and integration tests and save the baseline results.
6. Inspect the failed Deploy run logs in GitHub Actions and record the exact failing job/step before changing deployment code.
7. Confirm which providers are intended for production: PostgreSQL or QStash jobs, Cloudinary, Google Wallet, email provider, and WhatsApp provider.

**Exit criteria:** current baseline is reproducible; exact deployment failure is recorded or explicitly documented as unavailable; production provider decisions are written down.

### Batch 1 — Close authorization gaps (TNY-001 through TNY-005)

**Goal:** enforce least privilege and fail-closed behavior across tenants, branches, and staff operations.

Suggested implementation order:

1. Refactor `resolveTenantContext()` so database errors never grant access.
2. Reject unknown/missing/suspended businesses for non-superadmin users.
3. Resolve branch scope by role: owner has the explicitly approved business scope; manager and employee require active staff profiles and use assigned branch IDs.
4. Treat an empty branch list as zero access.
5. Require staff profiles for employee operations, including stamp issuance.
6. Fix daily stamp-limit enforcement and decide the timezone policy.
7. Review redemption, void, lookup, analytics, customer, and staff endpoints for the same branch/tenant assumptions.

**Required tests:**

- Tenant A cannot read or mutate Tenant B data.
- Suspended and missing tenants are denied.
- Database failures fail closed.
- Empty branch assignments grant no branch access.
- Manager and employee cannot act outside assigned branches.
- Missing/inactive staff profiles are denied.
- Daily limit is enforced across the correct business-local day.

**Exit criteria:** all new regression tests pass; all existing unit/integration tests pass; no known fail-open branch remains in the reviewed authorization paths.

### Batch 2 — Repair deployment and rollback (TNY-015 through TNY-019)

**Goal:** make CI/CD accurately report whether the application was built, migrated, deployed, and made healthy.

Suggested implementation order:

1. Fix secrets access in GitHub Actions conditions.
2. Add workflow syntax validation or an equivalent CI check.
3. Replace hard-coded Docker container lookup with Compose service discovery.
4. Make missing staging/production deployment configuration explicit and non-misleading.
5. Require and verify the Neon recovery branch before production migration, or document an approved alternative.
6. Verify the migration target is the intended branch and uses the unpooled database URL.
7. Add a post-deployment health check that verifies the new revision.
8. Test rollback, including the first-deployment case and a failed health-check case.
9. Align Node versions in CI and Docker.

**Required tests:**

- GitHub workflow validates.
- Dry-run completes without production mutation.
- Staging deploy fails/skips visibly when its hook is missing.
- Production migration cannot proceed without the required recovery safeguard.
- Container lookup finds the running Compose service.
- Failed deployment restores the previous image and verifies health.
- Container health check passes with the aligned Node runtime.

**Exit criteria:** a staging deployment is proven end-to-end; rollback is exercised; production deployment is not marked successful when any required step was skipped or failed.

### Batch 3 — Make jobs and campaigns recoverable (TNY-006 through TNY-009)

**Goal:** prevent lost jobs, stuck campaigns, and duplicate sends across restarts and multiple application instances.

Suggested implementation order:

1. Add job lease expiration and stale `processing` recovery.
2. Add job retry/dead-letter visibility and metrics.
3. Add atomic recipient claiming with a `processing` state and lease.
4. Implement a transactional outbox for campaign scheduling/enqueue.
5. Add reconciliation for campaigns whose records and queue state disagree.
6. Reject in-memory job backend in production configuration.
7. Define behavior for provider timeouts where the provider may have accepted a message even though the client did not receive the response.

**Required tests:**

- Worker crash after job claim is recoverable.
- Two pollers do not claim the same job.
- Two campaign workers do not claim the same recipient.
- Queue outage leaves an outbox event to retry.
- Application restart does not lose queued campaign work.
- A sent recipient is never resent by internal retry logic.
- Production configuration cannot select memory jobs.

**Exit criteria:** crash/restart, concurrency, and queue-outage tests pass against real PostgreSQL; no campaign can be silently stranded in `sending`.

### Batch 4 — Make provider behavior truthful and production-safe (TNY-010 through TNY-014)

**Goal:** avoid fake success and distinguish queued, manually actionable, accepted, delivered, failed, and simulated outcomes.

Suggested implementation order:

1. Make Wallet fake-client use explicit and development/test-only.
2. Make fake storage explicit and development/test-only.
3. Add production configuration/readiness validation for enabled providers.
4. Change manual WhatsApp delivery to an awaiting-action status.
5. Rename the WAHA bridge provider and keep it disabled in production.
6. Add WhatsApp approved-template support and delivery-status webhook processing.
7. Verify the Meta API version and request shape against current official docs.
8. Add safe provider timeout, error classification, idempotency, and retry behavior.

**Required tests:**

- Production never returns fake Wallet or Cloudinary success.
- Missing required credentials make readiness fail or the feature return a clear unavailable error.
- Manual WhatsApp link generation does not increment delivered counts.
- WAHA simulation is labelled as simulation and cannot run in production.
- Template validation and webhook status transitions are covered.

**Exit criteria:** every provider response accurately represents what happened; provider integration tests pass using test credentials or controlled provider sandboxes.

### Batch 5 — Final production-readiness validation

**Goal:** validate the complete product behavior after remediation.

Tasks:

1. Run formatting, linting, type-checking, build, all unit tests, all integration tests, migrations, and Docker build.
2. Run a clean-clone setup test using the documented README instructions.
3. Run tenant-isolation and authorization regression tests.
4. Run job crash/recovery and campaign concurrency tests.
5. Run staging deployment and health verification.
6. Run a rollback drill using a known-good previous image.
7. Test real provider credentials in a controlled staging environment.
8. Review logs for PII/secrets and verify Sentry scrubbing behavior.
9. Update architecture, deployment runbook, environment-variable documentation, and phase status.
10. Produce a release report with resolved issues, remaining limitations, test results, and deployment evidence.

**Exit criteria:** all P0/P1 items are closed; no unresolved critical/high findings remain; staging and rollback are demonstrated; remaining P2 items have an owner and a production feature gate.

---

## 5. Suggested pull-request breakdown

Keep the remediation reviewable. Suggested PRs:

| PR | Scope | Issues |
|---|---|---|
| PR 1 | Fail-closed tenant and staff authorization | TNY-001, TNY-002, TNY-003, TNY-004 |
| PR 2 | Business timezone and daily stamp limits | TNY-005 |
| PR 3 | Deployment workflow correctness and rollback | TNY-015, TNY-016, TNY-017, TNY-018, TNY-019 |
| PR 4 | PostgreSQL job lease and recovery | TNY-008, TNY-009 |
| PR 5 | Campaign outbox and atomic recipient claims | TNY-006, TNY-007 |
| PR 6 | Production-safe Wallet and storage providers | TNY-010, TNY-011 |
| PR 7 | Messaging status model and provider improvements | TNY-012, TNY-013, TNY-014 |
| PR 8 | Role-model consistency and final hardening | TNY-020 plus remaining cross-cutting findings |

A PR can be split further if it introduces a schema migration or changes public API behavior. Avoid combining security repairs with unrelated refactoring.

## 6. Required engineering rules for every fix

For each issue or PR:

1. Write a small plan describing affected files, behavior, security impact, migration needs, and tests.
2. Check the local `.env` and required test credentials before running integration tests; never commit secrets.
3. Add a regression test before or alongside the fix.
4. Keep the existing modular-monolith boundaries.
5. Keep PostgreSQL as the source of truth for durable state.
6. Do not silently swallow database, queue, or provider errors when doing so changes security or delivery outcomes.
7. Update OpenAPI schemas when a route or response contract changes.
8. Run the relevant tests, then the full CI-equivalent checks.
9. Review the complete diff before committing.
10. Update the README, architecture docs, runbooks, and environment example when behavior or configuration changes.

### Standard verification commands

```bash
npm ci
npm run format:check
npm run lint
npm run typecheck
npm run build
npm run test:unit
npm run db:migrate
npm run test:integration
npm test
```

Run the test database and Redis services using the repository's documented Compose test profile before integration tests. Confirm the exact scripts and prerequisites against the current `package.json` and README before execution.

## 7. Production release checklist

Use this checklist only after the corresponding fixes are merged and verified.

### Security and tenancy

- [ ] Unknown business IDs are rejected.
- [ ] Suspended businesses are rejected.
- [ ] Database errors never grant access.
- [ ] Manager/employee branch scope is exact.
- [ ] Empty branch assignments mean no access.
- [ ] Missing/inactive staff profiles are rejected.
- [ ] Daily stamp limits use the agreed business timezone.
- [ ] Cross-tenant isolation tests pass.

### Data and background processing

- [ ] Production cannot use the memory job backend.
- [ ] Processing jobs have leases and stale-lock recovery.
- [ ] Campaign queueing is durable through an outbox or equivalent.
- [ ] Recipient sends are atomically claimed.
- [ ] Duplicate/concurrent sends are tested.
- [ ] Campaign reconciliation is available.

### External integrations

- [ ] Production Wallet cannot silently use a fake client.
- [ ] Production file uploads cannot silently use fake storage.
- [ ] Manual WhatsApp links are not counted as sent messages.
- [ ] WhatsApp templates and status webhooks are implemented if required by campaign use cases.
- [ ] Provider credentials and permissions are verified in staging.

### Deployment and operations

- [ ] GitHub Actions workflow validation passes.
- [ ] CI passes on the release commit.
- [ ] Docker image builds and starts.
- [ ] Database recovery safeguard is verified before migration.
- [ ] Staging deploy and health check pass.
- [ ] Rollback is exercised and verified.
- [ ] Production health check validates DB and Redis.
- [ ] Logs, alerts, backups, and operational runbooks are reviewed.

## 8. Out of scope / items requiring separate verification

The remote source review did not conclusively verify the following. They should be tested in staging or reviewed separately rather than treated as confirmed defects:

- Actual Neon database URL, SSL, pooler, permissions, and production migration state.
- Actual Upstash Redis TLS connectivity and QStash signing configuration.
- Google Wallet issuer approval, service-account permissions, class creation, save links, and callbacks.
- Cloudinary credentials, upload transformations, and deletion behavior.
- Resend/Brevo sender-domain verification and real delivery.
- Meta WhatsApp business approval, approved templates, webhook subscription, and actual delivery.
- Render deploy hook and health URL configuration.
- Oracle Cloud VM SSH access, Docker Compose setup, image pull permissions, and rollback behavior.
- Frontend integration and end-to-end merchant/customer journeys, because this audit covered the backend repository.

## 9. Definition of done

Tany should be considered ready for production onboarding only when:

- All P0 and P1 issues in this document are fixed or explicitly accepted with a documented mitigation.
- Authorization is fail-closed and tenant/branch isolation has regression coverage.
- Durable jobs and campaign sends recover from process crashes and queue outages.
- External integrations cannot return fake success in production.
- Staging deploy, health verification, and rollback have been demonstrated.
- CI passes on the exact release commit.
- Operational and environment documentation matches the deployed system.

**Current audit conclusion:** the codebase has a strong foundation and a passing CI baseline, but the reviewed version should not yet be treated as production-ready until the security, job reliability, provider semantics, and deployment findings have been resolved and verified.
