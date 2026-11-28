# Tany — Latest Audit: Remaining Issues & Remediation Plan

**Repository:** `Ahmed-Abd-EL-Kareem/Tany`  
**Audit date:** 27 November 2026  
**Branch reviewed:** `main`  
**Latest reviewed commit:** `d1e613a2201668118dec93a9e9cfa4c97cf9a048`  
**Main remediation commit:** `f4d0dfa34385260aa451f4718b1a9c64d88a2a4b`  
**Previous audit baseline:** `94ed1abcd558b9f583de438c63ace78448e02434`

---

## 1. Executive summary

The latest remediation commits address most findings from the previous audit and the latest GitHub Actions CI run completed successfully. The CI run included formatting, linting, dependency audit, circular-dependency analysis, type-checking, unit tests, build, PostgreSQL migrations, integration tests, and Docker image build.

However, source inspection identified **11 remaining findings (TNY-037–TNY-047)**. Seven are classified as P1 because they affect production behavior, security, campaign delivery integrity, or a core feature. Four are P2 reliability/configuration issues.

**Current recommendation: do not declare the platform production-ready until the P1 findings are fixed and staging is genuinely deployed and smoke-tested.** A successful workflow status is not equivalent to a successful deployment: the latest Deploy run skipped its Render staging hook because `RENDER_STAGING_DEPLOY_HOOK` was empty, and no staging health URL was configured.

This is a GitHub source-code and Actions-run audit. It does not prove that live Neon, Meta WhatsApp, Resend/Brevo, QStash, Google Wallet, Cloudinary, Render, or production VM credentials and integrations work end to end.

## 2. Remaining findings

### TNY-037 — Production email can silently fail

**Priority:** P1 — Production blocker  
**Affected files:**
- `src/platform/email.ts`
- `src/config/env.ts`
- Relevant email/auth flows and tests

**Observed behavior**

`createEmailSender()` falls back to `ConsoleEmailSender` if the configured provider is missing credentials. Production does not currently reject `EMAIL_PROVIDER=console` or require credentials for the selected provider. In addition, `ResendEmailSender.send()` and `BrevoEmailSender.send()` log unsuccessful HTTP responses and network exceptions instead of propagating delivery failure.

**Impact**

Application flows may treat an email operation as successful even when no email was delivered. Verification, password-reset, invitation, or notification emails can silently disappear.

**Required remediation**

1. Add production environment validation for `EMAIL_PROVIDER`.
2. Reject `console` as a production provider.
3. Require `RESEND_API_KEY` when `EMAIL_PROVIDER=resend` and `BREVO_API_KEY` (or the explicitly supported Brevo credential) when `EMAIL_PROVIDER=brevo`.
4. Do not silently switch providers when production credentials are missing.
5. Throw a typed delivery error on non-2xx responses and network failures. Do not log provider response bodies if they may contain secrets or personal data.
6. Make callers either surface the failure or enqueue a retry using a durable job/outbox. Avoid reporting success before the provider has accepted the request.

**Acceptance criteria / tests**

- Production config rejects `EMAIL_PROVIDER=console`.
- Production config rejects a selected provider without its required credentials.
- Resend and Brevo non-2xx responses reject the `send()` promise.
- Network failures reject the `send()` promise.
- Successful provider responses resolve normally.
- Auth/verification flows do not return a false success when email delivery has failed.

### TNY-038 — Idempotency replay still has branch-authorization gaps

**Priority:** P1 — Security  
**Affected files:**
- `src/modules/stamps/service.ts`
- `src/modules/stamps/repository.ts`
- `tests/unit/modules/stamps/authorization.test.ts`

**Observed behavior**

`voidStampTransaction()` checks for an existing idempotency key and can return the existing transaction before verifying that the existing transaction is a `void`, that it refers to the requested original transaction, or that the caller is authorized for the original transaction's branch.

The cooldown recheck in `issueStamps()` also performs a second idempotency lookup and returns a transaction without repeating all operation-type, card, branch, and authorization checks performed by the initial replay path.

**Impact**

A caller can potentially retrieve transaction/card information through an idempotency replay path that bypasses the normal branch authorization and request-consistency checks.

**Required remediation**

1. Extract a shared replay-validation helper for stamp, redeem, and void operations.
2. Validate operation type, business, card, branch, and original transaction ID where applicable.
3. Verify the caller's active branch authorization before returning any replay result.
4. Apply the same helper to every idempotency lookup, including race-condition rechecks after cooldown checks and transaction-conflict recovery.
5. Prefer a repository-level atomic replay operation if it can validate all relevant transaction fields safely.

**Acceptance criteria / tests**

- A manager assigned to branch A cannot replay a void transaction from branch B.
- A stamp idempotency key cannot be replayed through the void endpoint.
- A void key cannot be reused with a different original transaction ID.
- The cooldown recheck rejects mismatched card, branch, and operation values.
- Owner/superadmin replay behavior remains valid within the intended business scope.

### TNY-039 — Campaign recipient claims can expire while the original worker is still sending

**Priority:** P1 — Message duplication / data integrity  
**Affected files:**
- `src/modules/campaigns/repository.ts`
- `src/modules/campaigns/worker.ts`
- `src/db/schema/campaigns.ts`
- New campaign-send migration(s)
- `tests/unit/modules/campaigns/campaigns.worker.test.ts`

**Observed behavior**

Campaign sends use a fixed five-minute stale-claim timeout based on `claimedAt`, but there is no per-recipient claim token or lease renewal. The worker claims a batch of up to 50 sends and processes the recipients sequentially. A slow batch can exceed five minutes, allowing another worker to reset and reclaim recipients that the first worker is still processing.

`markSendSent()`, `markSendFailed()`, and `markSendAwaitingAction()` update by send ID without checking that the caller still owns the claim. There is also an exhausted-attempt edge case: a stale send may be reset to `pending` after its attempt count has reached `maxAttempts`; it then cannot be claimed again but can continue to count as remaining work.

**Impact**

Two workers may send the same WhatsApp message or wallet notification. Stale workers may overwrite newer send results. Campaigns may remain stuck with pending rows that are no longer eligible for retry.

**Required remediation**

1. Add `claim_token` and explicit `lease_expires_at` (or equivalent) to `campaign_sends`.
2. Generate a new claim token for every successful claim.
3. Fence every send state transition by `business_id`, `send_id`, `status='sending'`, and `claim_token`.
4. Renew the lease while each claimed recipient is being processed, or claim smaller batches immediately before dispatch.
5. When recovering an expired claim, check its attempt count. Exhausted rows must become a terminal state (or `failed` with attempts exhausted), not pending.
6. Make retryability explicit and distinguish transient failures from permanent failures.
7. Ensure a worker that loses its lease cannot update the recipient or campaign counters.

**Acceptance criteria / tests**

- A worker running longer than five minutes does not lose a renewed claim.
- A second worker cannot claim a recipient whose lease is still valid.
- A stale worker cannot mark a recipient sent/failed after another worker owns the claim.
- An expired claim with exhausted attempts transitions to a terminal state.
- `hasRemainingWork()` returns false when only terminal sends remain.
- Concurrent worker tests prove each recipient is dispatched at most once under the supported provider/idempotency model.

### TNY-040 — WhatsApp webhook and worker transitions can double-count campaign counters

**Priority:** P1 — Data integrity  
**Affected files:**
- `src/routes/webhooks.ts`
- `src/modules/campaigns/repository.ts`
- `src/modules/campaigns/worker.ts`
- `src/db/schema/campaigns.ts`
- `tests/unit/modules/messaging/webhook.test.ts`
- Campaign worker integration tests

**Observed behavior**

The webhook reads the current send status before starting a transaction, then updates the send and campaign counters. The worker independently marks a send as sent and increments successful counters. Because the read and transition are not protected by a conditional update, a webhook and worker can both observe the old state and both increment counters. Duplicate callbacks can also race in the same way.

**Impact**

`successfulSends` and `failedSends` can drift from the actual campaign-send rows. A late failure callback can also race with a successful transition.

**Required remediation**

1. Implement a single atomic transition primitive for campaign sends.
2. Use conditional SQL updates with expected prior states and `RETURNING` to detect whether a transition actually occurred.
3. Update campaign counters in the same database transaction only when the send transition changed exactly one row.
4. Make webhook processing idempotent for duplicate provider callbacks.
5. Define allowed forward-only transitions and explicitly define the treatment of a late provider failure after acceptance/sent status.
6. Use the same transition primitive from the worker and webhook handler; do not maintain separate counter logic.
7. Add a reconciliation query/job that can recompute campaign totals from `campaign_sends` if counters ever drift.

**Acceptance criteria / tests**

- Replaying the same webhook multiple times does not change counters after the first transition.
- A worker/webhook race increments `successfulSends` only once.
- A failed callback increments failure count only if the state transition is valid and unique.
- Duplicate or out-of-order callbacks do not move a send backwards.
- A reconciliation test confirms campaign counters match the persisted send statuses.

### TNY-041 — Campaign template fields are accepted but not persisted by the service

**Priority:** P1 — Core feature incomplete  
**Affected files:**
- `src/modules/campaigns/service.ts`
- `src/modules/campaigns/repository.ts`
- `src/modules/campaigns/schemas.ts`
- `src/db/schema/campaigns.ts`
- `tests/unit/modules/campaigns/campaigns.service.test.ts`
- `tests/unit/modules/campaigns/campaigns.worker.test.ts`

**Observed behavior**

The create/update Zod schemas accept `templateName`, `templateLanguage`, and `templateComponents`, and the worker can build a WhatsApp template payload from persisted campaign data. However, `createCampaign()` does not pass those fields into `repository.create()`, and `updateCampaign()` does not include them in the update payload.

**Impact**

The normal campaign API cannot persist template configuration, so the worker's approved-template support cannot be used reliably through the campaign create/edit flow.

**Required remediation**

1. Persist all three template fields in `createCampaign()`.
2. Persist all provided template fields in `updateCampaign()` while preserving omitted values.
3. Validate template configuration: WhatsApp channel only, non-empty template name, valid language code, and supported/validated component structure.
4. Do not allow template fields on wallet campaigns unless a documented wallet equivalent is implemented.
5. Validate the relationship between free-form messages and approved templates, including business-initiated sends outside the 24-hour customer-service window.
6. Ensure the template data is included in campaign responses and worker payload construction.

**Acceptance criteria / tests**

- Create campaign with template fields, fetch it, and assert every field is preserved.
- Update one template field and assert other template fields remain unchanged.
- Reject invalid component structures and incompatible channel/template combinations.
- Worker sends the exact persisted template name, language, and interpolated parameters.

### TNY-042 — QStash backend is mixed with a PostgreSQL outbox that it does not consume

**Priority:** P1 — Conditional on `JOB_RUNNER_BACKEND=qstash`  
**Affected files:**
- `src/modules/campaigns/service.ts`
- `src/platform/job-runner.ts`
- `src/routes/jobs.ts`
- Outbox schema/migrations and publisher (if introduced)
- Campaign service integration tests

**Observed behavior**

`queueRecipients()` writes a `background_jobs` record transactionally. For the QStash backend, it then calls the worker enqueue path, which publishes independently to QStash. The QStash runner does not consume the PostgreSQL `background_jobs` table. If the QStash publish fails, the transactional PostgreSQL row remains pending but is not processed by the active QStash runner.

**Impact**

The database row may give the appearance of durable work while the actual QStash delivery failed. A campaign can remain in `sending` without a live job.

**Required remediation**

Choose and implement one consistent design:

**Preferred option — PostgreSQL transactional outbox + QStash publisher**

1. Insert an outbox record in the same transaction as campaign state and recipient creation.
2. Run a publisher that claims unpublished outbox records with leases/claim tokens.
3. Publish to QStash and mark the outbox record dispatched only after successful publication.
4. Retry failed publications with bounded backoff and expose dead-letter/error state.
5. Make the QStash callback idempotent because provider retries can deliver the same job more than once.

**Alternative — separate backend-specific enqueue transaction**

Use the PostgreSQL jobs table only when the PostgreSQL runner is selected. For QStash, introduce a durable publish-intent/outbox table rather than making an unconsumed `background_jobs` row look like a QStash job.

**Acceptance criteria / tests**

- Simulate QStash publish failure after database commit and prove the job is eventually retried.
- Simulate process termination between outbox commit and publication and prove recovery.
- Duplicate QStash callbacks do not duplicate campaign delivery.
- No campaign remains stranded indefinitely without observable/recoverable outbox state.

### TNY-043 — Scheduled campaigns and stranded-campaign reconciliation are not wired into an in-repository scheduler

**Priority:** P1 — Core feature / operational reliability  
**Affected files:**
- `src/modules/campaigns/service.ts`
- `src/server.ts`
- `src/jobs/` (new scheduler/job module)
- `src/platform/job-runner.ts`
- Scheduler and campaign integration tests

**Observed behavior**

The campaign service defines `processDueScheduledCampaigns()` and `reconcileStrandedCampaigns()`, but no invocation or job registration for these methods was found in the reviewed application startup and job modules. `startServer()` starts the general job runner and retention scheduler; the retention scheduler performs retention cleanup, not campaign scheduling/reconciliation.

**Impact**

Unless an external scheduler exists outside this repository, scheduled campaigns may never launch and stranded campaigns may never be reconciled automatically.

**Required remediation**

1. Register recurring campaign-maintenance jobs when the server starts, or explicitly configure and document an external scheduler.
2. Run `processDueScheduledCampaigns()` on a safe cadence.
3. Run `reconcileStrandedCampaigns()` on a safe cadence.
4. Make both operations concurrency-safe across multiple API replicas (for example, atomic status transition/claiming and database locks).
5. Ensure scheduler invocation itself is durable and observable.
6. Add metrics/logging for due campaigns, launched campaigns, reconciled campaigns, failures, and oldest stranded campaign age.

**Acceptance criteria / tests**

- A due scheduled campaign is launched without a manual API call.
- Two scheduler instances do not launch the same campaign twice.
- A sending campaign with pending recipients and no active job is re-enqueued.
- A campaign with an active job is not redundantly re-enqueued.
- Scheduler failure is observable and the next run recovers safely.

### TNY-044 — PostgreSQL job batches can expire before queued jobs start executing

**Priority:** P2 — Reliability  
**Affected files:**
- `src/platform/job-runner.ts`
- `src/db/schema/jobs.ts`
- `tests/unit/platform/job-runner.test.ts`

**Observed behavior**

The PostgreSQL runner claims a batch of up to 10 jobs, then processes them sequentially. Each job's heartbeat begins only when that job starts executing. Jobs waiting later in the claimed batch do not renew their leases while waiting. If preceding jobs take long enough, a queued job's five-minute lease may expire before its handler begins, allowing another worker to reclaim it.

**Impact**

Concurrent execution and duplicate side effects can occur even though claim-token fencing prevents a stale worker from overwriting final job status.

**Required remediation**

Choose one approach:

1. Claim only as many jobs as can begin immediately, and claim the next batch after processing; or
2. Execute jobs concurrently with a bounded worker pool and start heartbeats immediately after claiming; or
3. Renew every claimed job's lease while it is waiting in the local queue.

Also make the lease duration and heartbeat interval use the same configured values rather than duplicated constants. Confirm that losing a lease prevents any non-idempotent side effect, not merely the final status update.

**Acceptance criteria / tests**

- A job waiting behind another long-running job does not lose its lease.
- Two runner instances cannot start the same validly leased job.
- Lease renewal uses the configured lease duration.
- Lease loss is detected and stale ownership cannot mutate job state.

### TNY-045 — WhatsApp webhook verification token is optional in production configuration

**Priority:** P2 — Configuration / integration  
**Affected files:**
- `src/config/env.ts`
- `src/routes/webhooks.ts`
- `tests/unit/config/env.test.ts`
- `tests/unit/modules/messaging/webhook.test.ts`

**Observed behavior**

`WHATSAPP_VERIFY_TOKEN` is optional in the environment schema, including when `MESSAGING_PROVIDER=cloudapi`. The GET webhook challenge endpoint correctly returns 403 when it is missing, but deployment can start with Cloud API selected and the subscription-verification endpoint unusable.

**Required remediation**

1. Require a non-empty `WHATSAPP_VERIFY_TOKEN` in production when Cloud API webhooks are enabled.
2. Document the token and app-secret requirements in the environment reference.
3. Keep GET challenge verification separate from POST HMAC signature validation; both must be configured and tested.

**Acceptance criteria / tests**

- Production with Cloud API enabled and missing verify token fails config validation.
- Correct token returns the challenge.
- Wrong token returns 403.
- POST callbacks still require a valid HMAC over the exact raw request body.

### TNY-046 — SMS remains in the database TypeScript channel type although API validation removed it

**Priority:** P2 — Data/schema consistency  
**Affected files:**
- `src/db/schema/campaigns.ts`
- `src/modules/campaigns/schemas.ts`
- `src/modules/campaigns/worker.ts`
- New data migration if legacy SMS campaigns exist
- Campaign tests

**Observed behavior**

The API Zod schema permits only `whatsapp` and `wallet`, but `CampaignChannel` in the Drizzle schema still includes `'sms'`. The worker treats every non-wallet campaign as WhatsApp. Existing database rows with `channel='sms'` could therefore be routed through the WhatsApp provider if they remain processable.

**Required remediation**

1. Remove `'sms'` from the TypeScript database channel type if SMS is intentionally unsupported.
2. Add a migration to detect and safely handle legacy SMS campaigns and sends. Do not silently relabel them as WhatsApp.
3. Add a runtime guard in the worker to reject unsupported persisted channel values rather than falling through to WhatsApp.
4. Document that SMS requires a future dedicated provider implementation before being re-enabled.

**Acceptance criteria / tests**

- New API requests using SMS are rejected.
- Worker encountering a legacy SMS campaign fails safely without sending WhatsApp messages.
- Migration handles existing SMS data according to an explicit retention/cancellation policy.
- Application TypeScript types and API validation agree on supported channels.

### TNY-047 — Existing processing jobs may remain unrecoverable after lease migration

**Priority:** P2 — Upgrade/recovery reliability  
**Affected files:**
- `src/db/migrations/0026_add_job_lease_expires_at.sql`
- `src/db/schema/jobs.ts`
- `src/platform/job-runner.ts`
- Migration/integration tests

**Observed behavior**

Migration `0026_add_job_lease_expires_at.sql` adds a nullable `lease_expires_at` column. The claim/recovery query for expired processing jobs checks `lease_expires_at <= now`. Existing rows already in `processing` at the moment the migration is applied have `NULL` lease expiry and do not satisfy that predicate.

**Impact**

Jobs left in processing by the older implementation may never be reclaimed by the new lease-recovery query.

**Required remediation**

1. Add a forward migration that backfills existing `processing` rows with an expiry in the past (or otherwise marks them eligible for recovery).
2. Set `claim_token` to null for legacy rows if the previous implementation did not create claim tokens.
3. Ensure the runner handles null lease values defensively during the transition.
4. Preserve completed/failed jobs unchanged.

**Acceptance criteria / tests**

- Seed a legacy processing row with null lease expiry, apply the migration, and prove the runner can reclaim or terminally fail it.
- Completed and failed jobs are not changed by the backfill.
- The migration is safe to run in the normal deployment sequence.

---

## 3. Updated status of previous findings (TNY-021–TNY-036)

| Previous ID | Finding | Latest status | Remaining concern |
|---|---|---|---|
| TNY-021 | Production migration job-runner config missing | Fixed | `JOB_RUNNER_BACKEND=postgres` is now set for production migration execution. |
| TNY-022 | Console messaging could report fake success | Fixed | Production validation rejects console and console provider throws in production. |
| TNY-023 | WhatsApp webhook signature optional | Mostly fixed | POST HMAC is mandatory and hardcoded verification fallback removed; verify token is still optional in config (TNY-045). |
| TNY-024 | Unbounded campaign recipient retries | Partial | Attempt metadata and bounded claims added; stale/terminal-state handling needs completion (TNY-039). |
| TNY-025 | Stale campaign claims based on creation time | Partial | `claimedAt` is used, but no recipient lease token/renewal exists (TNY-039). |
| TNY-026 | Campaign completion could race with active work | Partial | `hasRemainingWork()` is present, but claim recovery and terminal-state semantics can leave campaigns stuck (TNY-039). |
| TNY-027 | QStash enqueue durability | Partial | A PostgreSQL job is inserted, but QStash does not consume that job table (TNY-042). |
| TNY-028 | Background job lease lacked renewal/fencing | Mostly fixed | Claim token and heartbeat were added; sequentially claimed jobs may expire before their execution begins (TNY-044). |
| TNY-029 | Production Neon recovery could be skipped | Implemented | Production workflow fails when required Neon recovery secrets are missing. Live recovery/restore has not been exercised. |
| TNY-030 | Timezone day-boundary calculation | Fixed in code/tests | Tests now cover negative offsets, half-hour offsets, and DST cases. |
| TNY-031 | SMS channel advertised without SMS provider | Partial | API schema removes SMS, but database type still includes it and worker fallback can route legacy SMS as WhatsApp (TNY-046). |
| TNY-032 | Approved WhatsApp templates not wired into campaigns | Partial | Worker supports template payload construction, but create/update service methods do not persist template fields (TNY-041). |
| TNY-033 | Webhook delivery status updates/counter drift | Partial | Status transitions exist, but webhook/worker races can still double-count (TNY-040). |
| TNY-034 | Daily stamp limit concurrency | Fixed in code/tests | Advisory lock and in-transaction recheck added. Production database behavior still requires operational validation. |
| TNY-035 | Idempotency replay branch authorization | Partial | Stamp/redeem paths improved; void replay and cooldown recheck remain incomplete (TNY-038). |
| TNY-036 | Graph API version hardcoded | Implemented | Version is now configurable via `WHATSAPP_GRAPH_API_VERSION`; verify supported version before production rollout. |

## 4. Deployment and release verification issue

### Latest workflow outcome

The latest CI run completed successfully:

- Format check
- ESLint with zero warnings
- Circular dependency check
- Production dependency audit
- TypeScript type-check
- Hermetic unit tests
- Build and OpenAPI initialization
- PostgreSQL migrations
- Integration tests
- Docker image build

The latest Deploy workflow also completed with a successful overall conclusion, but the actual staging deployment step did **not** run its deployment hook. The job log showed empty `RENDER_HOOK` and `HEALTH_URL` values and emitted a warning that the Render staging deploy trigger was skipped.

**Remediation actions**

1. Configure `RENDER_STAGING_DEPLOY_HOOK` in the appropriate GitHub environment.
2. Configure `STAGING_HEALTH_URL` and require a successful health response after triggering deployment.
3. Change the workflow so a missing deployment hook fails a release deployment, or make the job conclusion explicitly distinguish `skipped` from `deployed`.
4. Add a post-deploy smoke test for authentication, tenant isolation, database, Redis, and one safe representative application flow.
5. Exercise the Neon recovery branch process and documented restore procedure in a non-production environment.
6. Verify the production workflow separately; the latest main-branch push selected the staging path and did not deploy production.

**Release gate:** A green CI run is necessary but not sufficient. Do not mark a release deployed unless the deployment trigger and remote health/smoke checks actually ran and passed.

## 5. Recommended implementation order

The remediation should be completed in small, reviewable batches. Avoid combining unrelated schema, auth, and messaging changes in one large commit.

### Batch 0 — Reproduce and protect the current baseline

**Scope:** Baseline and test harness

1. Start from the latest `main` commit and confirm a clean working tree.
2. Run the existing CI commands locally or in a clean container.
3. Capture current unit/integration test counts and migration state.
4. Add regression tests for the findings below before changing implementation.
5. Preserve compatibility with existing database rows and deployments; introduce forward-only migrations.

**Exit criteria:** Existing CI remains green and each new issue has a failing regression test or a reproducible test scenario.

### Batch 1 — Security and production email

**Scope:** TNY-037 and TNY-038

1. Enforce production email provider and credential validation.
2. Make provider send failures observable to callers and retry-capable.
3. Extract common idempotency replay authorization/consistency validation.
4. Fix void replay and cooldown recheck paths.

**Exit criteria:** Email never silently succeeds after provider failure; all replay endpoints enforce business and branch authorization.

### Batch 2 — Campaign recipient ownership and state transitions

**Scope:** TNY-039 and TNY-040

1. Add recipient claim token/lease fields and migration.
2. Add claim renewal and ownership-fenced send transition methods.
3. Correct stale/exhausted retry handling.
4. Implement atomic status transition plus counter update.
5. Route both worker and webhook changes through the same repository transition APIs.
6. Add a campaign-counter reconciliation query or maintenance operation.

**Exit criteria:** Slow workers, duplicate webhooks, and concurrent delivery processing do not duplicate sends or counter increments.

### Batch 3 — Complete WhatsApp template API flow

**Scope:** TNY-041

1. Persist template fields on create and update.
2. Validate template name, language, and components.
3. Validate channel/template compatibility.
4. Verify provider payload construction and interpolation.
5. Document operational requirements for approved templates and business-initiated messages.

**Exit criteria:** An API-created campaign can be fetched with its template configuration and the worker sends that exact template.

### Batch 4 — Durable QStash dispatch and scheduler recovery

**Scope:** TNY-042 and TNY-043

1. Decide on one explicit architecture for PostgreSQL outbox and QStash dispatch.
2. Implement outbox publisher, claims, retries, dead-letter visibility, and idempotent callbacks as applicable.
3. Wire due-campaign processing and stranded-campaign reconciliation into a recurring scheduler or documented external cron.
4. Make scheduler work safe across multiple API instances.
5. Add operational metrics and alerts for stranded campaigns and failed dispatches.

**Exit criteria:** Campaign jobs survive process restarts, QStash publication failures, duplicate callbacks, and multi-instance scheduler execution.

### Batch 5 — Job runner and data-model consistency

**Scope:** TNY-044, TNY-045, TNY-046, and TNY-047

1. Correct batch claim/heartbeat timing in the PostgreSQL job runner.
2. Require the WhatsApp webhook verification token in the correct production configuration.
3. Remove SMS from the Drizzle channel type and handle existing SMS rows safely.
4. Add a migration to recover legacy processing jobs with null lease expiry.

**Exit criteria:** No job lease expires while waiting in a local batch; supported channel definitions agree across database/API/worker; legacy jobs are recoverable.

### Batch 6 — Full verification and staging release

1. Run formatting, lint with `--max-warnings=0`, type-check, build, circular dependency check, dependency audit, unit tests, integration tests, and Docker build.
2. Run migration tests from a database at the previous released schema version, not only from an empty database.
3. Add concurrency tests using real PostgreSQL transactions for recipient claims, webhook transitions, job claims, and stamp limits.
4. Configure Render staging deployment hook and health URL.
5. Trigger staging deployment and verify the remote application health endpoint.
6. Execute smoke tests against the deployed staging origin.
7. Test recovery procedures and capture evidence before any production rollout.

**Exit criteria:** All CI checks pass; database upgrade tests pass; staging deployment really occurs; post-deploy health and smoke tests pass; all P1 findings are closed.

---

## 6. Suggested PR/commit breakdown

| PR / batch | Included findings | Suggested focus |
|---|---|---|
| PR 1 | TNY-037 | Production email configuration and truthful provider errors |
| PR 2 | TNY-038 | Shared idempotency replay authorization |
| PR 3 | TNY-039 | Recipient lease tokens, bounded retry recovery, ownership fencing |
| PR 4 | TNY-040 | Atomic campaign-send transitions and counter reconciliation |
| PR 5 | TNY-041 | Campaign template persistence and validation |
| PR 6 | TNY-042 | Durable QStash outbox/publisher architecture |
| PR 7 | TNY-043 | Scheduled campaign processing and stranded-campaign reconciler |
| PR 8 | TNY-044–047 | Job-runner queue leases, webhook env, SMS schema cleanup, legacy-job migration |
| PR 9 | Release gate | Staging secrets, real deploy trigger, health checks, smoke tests, restore rehearsal |

## 7. Regression test matrix

| Area | Required scenario | Expected result |
|---|---|---|
| Email config | Production with console provider | Startup/config validation fails |
| Email config | Selected provider missing credentials | Startup/config validation fails |
| Email delivery | Provider returns HTTP 4xx/5xx | Delivery promise rejects; caller sees failure |
| Email delivery | Network timeout/error | Delivery promise rejects or durable retry is recorded |
| Stamp idempotency | Manager replays void key from unauthorized branch | 403; no transaction data returned |
| Stamp idempotency | Wrong transaction type/original transaction ID | 400; no replay returned |
| Campaign claims | One recipient runs longer than lease interval | Original worker retains lease or safely loses ownership before side effects |
| Campaign claims | Two workers claim concurrently | Same recipient is not actively owned by both |
| Campaign claims | Expired claim has max attempts exhausted | Terminal failure; campaign does not remain stuck |
| Webhook | Identical callback delivered repeatedly | One state transition and one counter update |
| Webhook/worker race | Worker and webhook complete simultaneously | Counter changes exactly once |
| Templates | Create/update/fetch campaign with approved template data | Data persists and worker sends it correctly |
| QStash | Publish fails after outbox commit | Publisher retries; job is eventually dispatched or dead-lettered visibly |
| QStash | Duplicate callback | Handler is idempotent; no duplicate campaign side effects |
| Scheduler | Campaign reaches scheduled time | One scheduler launch occurs automatically |
| Scheduler | Campaign has no active job but has pending sends | Reconciler re-enqueues it |
| Job runner | Job waits behind a long-running job | Lease is renewed or the job is not prematurely claimed |
| Webhook config | Cloud API selected without verify token | Production config validation fails |
| SMS compatibility | Legacy SMS campaign reaches worker | Safely rejected; never routed through WhatsApp |
| Migration | Existing processing job has null lease | Migration/runner makes it recoverable |
| Deployment | Staging hook missing | Deployment job fails or explicitly reports skipped, never reports deployed |
| Deployment | Staging hook configured | Trigger and remote health/smoke checks pass |

## 8. Definition of done

The platform can be considered ready for a controlled production rollout only when all of the following are true:

- [ ] All P1 findings TNY-037–TNY-043 are fixed and covered by regression tests.
- [ ] All P2 findings TNY-044–TNY-047 are fixed or have a documented, accepted mitigation.
- [ ] Previous findings TNY-021–TNY-036 remain resolved without regressions.
- [ ] CI passes: formatting, lint with zero warnings, type-check, build, audit, circular-dependency check, unit tests, integration tests, and Docker build.
- [ ] Migrations are tested both from an empty database and from the prior released schema.
- [ ] Multi-worker tests cover campaign recipient claims, webhook delivery status transitions, and job leases.
- [ ] Production email and WhatsApp configuration fails fast when required credentials are missing.
- [ ] Campaign scheduling and stranded-campaign reconciliation are operational and observable.
- [ ] Staging deployment hook and health URL are configured and actually exercised.
- [ ] Staging smoke tests pass against the deployed application.
- [ ] Neon recovery branch creation and database restore procedures are tested and documented.
- [ ] Production rollout is explicitly approved after staging verification.

## 9. Audit limitations

- This audit inspected the latest GitHub `main` source and GitHub Actions metadata/logs available at the time of review.
- Passing CI demonstrates that the configured tests passed; it does not prove all external providers or production infrastructure are correctly configured.
- No production credentials were inspected or exercised.
- No live WhatsApp, email, QStash, wallet, storage, Render, or Neon end-to-end test was performed as part of this audit.
- The scheduler finding means no in-repository invocation was found; an external scheduler could exist, but it must be documented and verified before relying on it.
- Findings should be rechecked against the repository head before implementing fixes, because `main` may advance after this audit.

---

**Recommended next step:** Implement Batch 1 first (email delivery correctness and idempotency replay authorization), then Batch 2 (campaign recipient leases and atomic webhook/worker transitions). These address the most immediate security, message duplication, and data-integrity risks.
