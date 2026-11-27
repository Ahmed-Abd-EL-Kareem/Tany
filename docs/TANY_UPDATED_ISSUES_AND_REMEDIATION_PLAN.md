# Tany — Updated Issues Register & Remediation Plan

**Repository:** [Ahmed-Abd-EL-Kareem/Tany](https://github.com/Ahmed-Abd-EL-Kareem/Tany)  
**Audit date:** 27 November 2026  
**Audited branch:** `main`  
**Audited commit:** `94ed1abcd558b9f583de438c63ace78448e02434`  
**Previous baseline:** `e36dff625b5ab00ab99876e9f61ea93cf07c5213`  
**Scope:** Follow-up source-code review of the changes made after the previous 20-item audit. This document records remaining issues and a recommended implementation sequence. It is not a claim that any fixes in this document have already been implemented.

---

## 1. Executive summary

The latest update contains meaningful improvements to tenant authorization, branch enforcement, daily-stamp timezone handling, background-job recovery, campaign dispatch, production provider behavior, and deployment scripts.

However, the latest source still contains several important correctness and operational risks. The highest-priority items are:

1. Production database migrations can fail because the deploy workflow does not provide `JOB_RUNNER_BACKEND=postgres` even though production environment validation rejects the default `memory` backend.
2. Production messaging can silently use the console provider and count logged messages as sent.
3. WhatsApp webhook signature verification is optional when `WHATSAPP_APP_SECRET` is missing.
4. Campaign send retries and claims are not sufficiently bounded or leased, creating risks of endless retries, duplicate sends, and incorrect campaign completion.
5. The QStash campaign path does not have a durable transactional outbox.
6. The timezone helper calculates incorrect day boundaries for negative UTC offsets.
7. Staff daily stamp limits are checked outside the transaction that records the stamp, so concurrent requests can exceed the limit.

**Recommendation:** Do not treat the current repository state as production-ready for real customer messaging. Resolve all P0/P1 items, add the missing regression tests, and perform deployment/recovery validation with real staging infrastructure before a production rollout.

### Severity definitions

| Priority | Meaning |
|---|---|
| **P0** | Critical security/data-integrity issue or release blocker requiring immediate attention |
| **P1** | High-impact production reliability, security, or business-logic issue; fix before production rollout |
| **P2** | Important functional or operational issue; fix before feature is advertised as supported |
| **P3** | Improvement or lower-risk hardening |

---

## 2. Issue register

## P0/P1 — Production blockers

### TNY-021 — Production migration environment is missing `JOB_RUNNER_BACKEND`

**Priority:** P1 — Release blocker  
**Area:** Deployment / configuration  
**Affected files:**
- `.github/workflows/deploy.yml`
- `src/config/env.ts`
- `src/db/migrate.ts`

**Observed behavior**

The production migration step sets `NODE_ENV=production` but does not set `JOB_RUNNER_BACKEND`. The environment schema defaults this setting to `memory`, while its production refinement rejects `memory`. The migration command imports the shared config, so it can fail during config initialization before migrations run.

**Impact**

A production deploy can stop at the migration stage even when the database credentials are correct. This may block every production release that uses this workflow.

**Required fix**

1. Add `JOB_RUNNER_BACKEND: postgres` to the migration step environment.
2. Confirm the migration entry point does not initialize unrelated runtime dependencies unnecessarily.
3. Add a CI test that executes the compiled migration entry point with the same environment variables supplied by the production migration job.
4. Keep `NODE_ENV=production` in this test so production validation is actually exercised.

**Acceptance criteria**

- The compiled migration entry point starts with `NODE_ENV=production` and `JOB_RUNNER_BACKEND=postgres`.
- Removing `JOB_RUNNER_BACKEND` from the workflow test reproduces the expected validation failure, proving the test covers this regression.
- A staging deployment successfully applies a new migration using the same workflow environment.

---

### TNY-022 — Production messaging can silently use the console provider

**Priority:** P1  
**Area:** Messaging / configuration  
**Affected files:**
- `src/config/env.ts`
- `src/modules/messaging/factory.ts`
- `src/modules/messaging/providers/console.ts`
- `src/modules/messaging/providers/cloudapi.ts`

**Observed behavior**

`MESSAGING_PROVIDER` defaults to `console`. `ConsoleMessagingProvider.send()` logs the message but returns `success: true`. The campaign worker interprets that response as a successful send and increments successful-send counters.

The production configuration currently prohibits unofficial WAHA/Baileys providers, but it does not prohibit `console` or require Cloud API credentials when `cloudapi` is selected.

**Impact**

A production deployment with a missing or incorrectly configured provider can report campaign messages as delivered even though no customer received them. The console provider may also write message bodies and recipient details to logs.

**Required fix**

1. Reject `MESSAGING_PROVIDER=console` in production.
2. Require an explicit production provider instead of silently using a development default.
3. When `cloudapi` is selected, require a non-empty `WHATSAPP_CLOUD_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, and the required webhook secrets.
4. Make the console provider return a non-delivery result or throw if it is ever accidentally used in production.
5. Ensure log redaction prevents access tokens, full message bodies, and unnecessary personal data from being written to logs.
6. Add a startup/readiness check that reports the configured provider and whether it is actually usable, without exposing secrets.

**Acceptance criteria**

- Production configuration fails when the provider is `console`.
- Production configuration fails when `cloudapi` is selected without required credentials.
- An integration test proves a console log cannot increment `successfulSends` in production.
- A configured Cloud API provider is tested against a controlled HTTP mock and returns a provider message ID.

---

### TNY-023 — WhatsApp webhook signature validation is optional

**Priority:** P1  
**Area:** Security / inbound webhooks  
**Affected files:**
- `src/routes/webhooks.ts`
- `src/config/env.ts`
- `src/modules/messaging/webhook.ts`
- `tests/unit/modules/messaging/webhook.test.ts`

**Observed behavior**

The POST webhook verifies `X-Hub-Signature-256` only when `WHATSAPP_APP_SECRET` is configured. If the secret is absent, the endpoint accepts the request without verifying its authenticity. The GET subscription route also uses the hardcoded fallback token `tany_verify_token` when `WHATSAPP_VERIFY_TOKEN` is absent.

**Impact**

An unauthenticated party may be able to submit fake delivery-failure updates or otherwise manipulate message and campaign-send statuses. A predictable verification token also weakens webhook setup security.

**Required fix**

1. Require `WHATSAPP_APP_SECRET` and `WHATSAPP_VERIFY_TOKEN` whenever the Meta WhatsApp webhook is enabled.
2. In production, reject all POST requests if the app secret is not configured; never silently skip HMAC verification.
3. Remove the hardcoded GET verification-token fallback.
4. Keep signature verification against the exact raw request body captured before JSON parsing.
5. Validate malformed, missing, wrong-length, and invalid signatures safely.
6. Add production configuration tests for missing webhook secrets.

**Acceptance criteria**

- Missing app secret in production results in startup/configuration failure or a webhook endpoint that is explicitly disabled.
- Missing, malformed, or incorrect signatures return 401.
- A valid HMAC over the exact raw body is accepted.
- A body modified after signing is rejected.
- No default webhook verification token exists in production code.

---

### TNY-024 — Campaign recipient retries are not bounded

**Priority:** P1  
**Area:** Campaign delivery / queue processing  
**Affected files:**
- `src/modules/campaigns/worker.ts`
- `src/modules/campaigns/repository.ts`
- `src/db/schema/campaigns.ts`
- New migration under `src/db/migrations/`

**Observed behavior**

The worker claims records with status `pending` or `failed`. When dispatch fails, `recordPermanentFailure()` sets the status to `failed`, but there is no persisted per-recipient attempt count or terminal-failure state. Since failed rows are eligible for claiming again, the same failed recipient can be sent repeatedly.

When a batch has exactly 50 failed rows, the worker can claim the same rows again on its next loop iteration and continue indefinitely.

**Impact**

- Repeated sends to the same customer.
- Repeated provider/API charges.
- Campaign jobs that never finish.
- Worker CPU/network usage and message quota consumption.

**Required fix**

1. Add persisted `attemptCount`, `maxAttempts`, `nextAttemptAt`, and/or an explicit `retryable`/terminal state to campaign sends.
2. Distinguish transient failures from permanent failures (invalid number, opted-out customer, invalid template, revoked permission, etc.).
3. Claim only `pending` sends and retryable failures whose next attempt is due and whose attempt count is below the limit.
4. Increment the attempt counter atomically when a send is claimed or a delivery attempt begins; define the exact semantics and test them.
5. Apply exponential backoff with a maximum delay and jitter for transient failures.
6. Do not retry opt-outs or permanent provider rejections.
7. Add a reconciliation process for exhausted sends and campaigns that have no remaining deliverable recipients.

**Acceptance criteria**

- A test with 50 permanently failing recipients terminates after the configured maximum attempts.
- Permanent failures are not reclaimed.
- Transient failures are retried only when `nextAttemptAt` is due.
- Attempts and state transitions persist across process restarts.
- Repeated job delivery does not resend a recipient already marked sent or awaiting manual action.

---

### TNY-025 — Campaign recipient claims use `createdAt` as the stale-claim clock

**Priority:** P1  
**Area:** Campaign concurrency / duplicate delivery  
**Affected files:**
- `src/modules/campaigns/repository.ts`
- `src/db/schema/campaigns.ts`
- New migration under `src/db/migrations/`

**Observed behavior**

`claimDeliverableSends()` recovers stale `sending` rows by checking whether `createdAt` is more than five minutes old. `createdAt` is the row creation timestamp, not the time at which a worker claimed the row. A long-lived pending recipient can therefore be reclaimed immediately after it is first marked `sending`, because its creation time may already be older than five minutes.

The current implementation also has no explicit lease expiry or ownership token on each campaign send.

**Impact**

Two workers may send the same WhatsApp message concurrently. This is especially likely for campaigns with large audiences or slow provider responses.

**Required fix**

1. Add `claimedAt`, `leaseExpiresAt`, and a unique `claimToken`/worker token to `campaign_sends`.
2. Set these fields atomically when claiming each batch.
3. Recover only records whose `leaseExpiresAt` has expired.
4. Extend leases when a worker is still processing long batches, or keep batches sufficiently small and renew their lease while processing.
5. Require the active claim token when marking a send sent, failed, or awaiting manual action.
6. Ensure stale workers cannot overwrite the status written by a newer claimant.

**Acceptance criteria**

- An old `createdAt` value alone never makes an active claim stale.
- Two concurrent workers cannot claim the same unexpired send.
- An expired claim can be recovered by another worker.
- A worker with an expired/replaced claim token cannot update the send.
- A test simulates provider latency longer than five minutes without duplicate delivery.

---

### TNY-026 — Campaign can be marked completed while other workers are still sending

**Priority:** P1  
**Area:** Campaign state machine  
**Affected files:**
- `src/modules/campaigns/worker.ts`
- `src/modules/campaigns/repository.ts`

**Observed behavior**

At the end of `processCampaign()`, the worker sets campaign status to `completed` unconditionally. A worker may see no claimable records because another worker currently holds records in `sending`, then mark the entire campaign completed while delivery is still in progress.

**Impact**

Campaign status and statistics become misleading. A second worker can later finish sends after the campaign has already been marked completed. The campaign may also appear complete while retryable sends remain.

**Required fix**

1. Add a repository method that calculates remaining campaign work from persisted statuses.
2. Update campaign state inside a transaction after all relevant send rows have been checked.
3. Mark a campaign completed only when there are no pending, sending, or retryable records.
4. Represent awaiting-manual-action recipients separately; they must not be counted as delivered, and product requirements should determine whether they block campaign completion.
5. Make status transitions conditional on the current status to prevent stale workers from overwriting newer state.

**Acceptance criteria**

- A campaign with at least one `sending` row cannot become completed.
- A campaign with retryable pending work cannot become completed.
- Concurrent worker tests produce the same final state as sequential execution.
- `successfulSends` equals the count of sends actually accepted/sent according to the documented metric definition.

---

### TNY-027 — QStash campaign enqueue is not durable

**Priority:** P1  
**Area:** Campaign dispatch / job durability  
**Affected files:**
- `src/modules/campaigns/service.ts`
- `src/modules/campaigns/worker.ts`
- `src/platform/job-runner.ts`
- `src/db/schema/jobs.ts`
- New migration(s) if outbox state is added

**Observed behavior**

For the PostgreSQL runner, the campaign service inserts the `campaign.send` job into `background_jobs` inside the same transaction that creates recipient rows and updates the campaign status. For the QStash runner, it commits database changes first and then calls `worker.enqueue()` asynchronously. If the QStash publish fails, the error is logged, but campaign state remains `sending` and there may be no durable job to resume it.

**Impact**

Campaigns can become stranded with pending recipients and no active job. The HTTP request may already have returned success, so the business owner may not know that processing never started.

**Required fix**

1. Use the database `background_jobs` table as a durable outbox for all backends, including QStash.
2. Insert the outbox record in the same transaction as campaign/send creation.
3. Build a dispatcher that claims unpublished outbox records, publishes to QStash, and records the provider message ID/dispatch state.
4. Retry failed publishes with bounded backoff and visibility into terminal failures.
5. Add a reconciliation task that finds campaigns in `sending` with pending recipients but no active dispatch job and re-enqueues them safely.

**Acceptance criteria**

- Simulated QStash outage does not lose a campaign job.
- The outbox dispatcher retries after transient publish failures.
- Duplicate dispatcher execution does not create duplicate recipient sends.
- Stranded campaigns are detected and repaired by reconciliation.

---

### TNY-028 — PostgreSQL job leases have no renewal or ownership fencing

**Priority:** P1  
**Area:** Background jobs / multi-instance reliability  
**Affected files:**
- `src/platform/job-runner.ts`
- `src/db/schema/jobs.ts`
- `tests/unit/platform/job-runner.test.ts`

**Observed behavior**

The PostgreSQL job store assigns a five-minute lease when a job is claimed. Lease recovery exists, but the current runner does not renew leases while handlers are running. `markCompleted`, `rescheduleForRetry`, and `markFailed` update rows by job ID without confirming that the worker still owns the lease.

**Impact**

A job taking longer than five minutes may be reclaimed by another process while the first process is still executing. The two workers can perform the same operation concurrently, and the stale worker may overwrite the new worker's status.

**Required fix**

1. Add a claim/lease token or monotonically increasing fencing token to background jobs.
2. Renew the lease while a handler is active, using a bounded heartbeat interval.
3. Make all completion/retry/failure writes conditional on the active claim token and expected status.
4. If lease renewal fails, cancel or safely stop the old handler where possible; otherwise ensure all side effects are idempotent.
5. Add a maximum execution time and clear operational handling for jobs that repeatedly exceed it.

**Acceptance criteria**

- A job that runs longer than the default lease is not reclaimed while its lease is being renewed.
- An expired worker cannot complete or reschedule a job after another worker has claimed it.
- Two server instances can process different jobs concurrently without duplicate claims.
- Recovery and poison-pill tests still pass.

---

### TNY-029 — Production Neon recovery branch can be skipped

**Priority:** P1  
**Area:** Deployment / database recovery  
**Affected files:**
- `.github/workflows/deploy.yml`
- Deployment documentation / runbook

**Observed behavior**

The updated workflow emits a warning and exits successfully when `NEON_API_KEY` or `NEON_PROJECT_ID` is missing. It can then continue to production migration without creating a pre-migration recovery branch.

The workflow's production rollback restores the previous Docker image after a failed health check, but does not restore the database to a previous state or switch the application to a verified recovery branch.

**Impact**

A migration can irreversibly change production data/schema without a confirmed recovery point. Rolling back only the container image may leave the previous application incompatible with the new database schema.

**Required fix**

1. Require Neon recovery credentials for production migrations; missing credentials must fail the production workflow.
2. Create the recovery branch and verify that it exists before any production schema migration.
3. Store the recovery branch identifier and target database branch in the workflow summary/deployment record.
4. Use expand/contract migrations so the old and new application versions can coexist during rollout.
5. Document and rehearse point-in-time recovery/branch restore procedures. Do not automatically restore production data without explicit approval and verified recovery criteria.
6. Make staging skip behavior explicit and avoid presenting a skipped deployment/migration as a successful completed deployment.

**Acceptance criteria**

- Production migration fails before touching the database if a recovery point cannot be created and verified.
- A staging rehearsal demonstrates how to recover from a failed schema rollout.
- Production rollback instructions cover both application image and database compatibility/recovery.

---

## P2 — Important functional and correctness issues

### TNY-030 — Timezone day-boundary calculation is incorrect for negative UTC offsets

**Priority:** P2  
**Area:** Business timezone / daily limits  
**Affected files:**
- `src/platform/timezone.ts`
- `tests/unit/modules/stamps/timezone.test.ts`

**Observed behavior**

The helper formats the target local date, constructs UTC midnight for that date, then formats that instant to derive an offset using only hour and minute. For timezones west of UTC, the constructed instant belongs to the previous local calendar day. Treating its local time as an offset can shift the calculated start of day by 24 hours.

Example identified during review: for `America/New_York` on 15 January 2026, local midnight should be `2026-01-15T05:00:00.000Z`. The current algorithm can return `2026-01-14T05:00:00.000Z`.

**Impact**

Daily stamp counts can include transactions from the wrong business day for businesses in negative-offset timezones.

**Required fix**

1. Replace the offset calculation with a tested timezone-aware conversion that derives the offset for the target local calendar date, including year/month/day rollover.
2. Consider using a dedicated timezone library if the native `Intl` implementation becomes difficult to reason about.
3. Add test cases for a negative offset, positive offset, half-hour/quarter-hour offset, UTC, and a daylight-saving transition.

**Acceptance criteria**

- `America/New_York` winter and summer day boundaries are correct.
- `Asia/Kolkata` and `Australia/Adelaide` test cases are correct.
- Tests cover a date boundary around DST transition days.
- Existing Cairo and UTC tests remain green.

---

### TNY-031 — SMS campaign channel is exposed without an SMS provider

**Priority:** P2  
**Area:** Campaign channel support  
**Affected files:**
- `src/modules/campaigns/schemas.ts`
- `src/modules/campaigns/worker.ts`
- `src/modules/messaging/types.ts`
- `src/modules/messaging/factory.ts`
- `src/modules/messaging/providers/`

**Observed behavior**

Campaign channels include `sms`, but the current provider factory has no real SMS implementation. The WhatsApp Cloud API provider always posts to Meta's WhatsApp Graph API, and the manual provider produces a WhatsApp `wa.me` URL. Passing `channel: 'sms'` does not result in SMS delivery.

**Impact**

Users can create campaigns that claim to use SMS but are not actually sent as SMS.

**Required fix**

Choose one of the following:
- Implement a genuine SMS provider, its credentials, message validation, and delivery-status webhook; or
- Remove/disable `sms` from the supported campaign channels until such a provider exists.

**Acceptance criteria**

- Every channel shown as supported maps to a provider that actually delivers through that channel.
- Unsupported channels fail validation before recipient rows are queued.
- Provider tests verify the endpoint and payload are for the selected channel.

---

### TNY-032 — Approved WhatsApp templates are not connected to campaign dispatch

**Priority:** P2  
**Area:** WhatsApp Business Platform compliance / campaign content  
**Affected files:**
- `src/db/schema/campaigns.ts`
- `src/modules/campaigns/schemas.ts`
- `src/modules/campaigns/service.ts`
- `src/modules/campaigns/worker.ts`
- `src/modules/messaging/types.ts`
- `src/modules/messaging/providers/cloudapi.ts`

**Observed behavior**

The Cloud API provider accepts a `templateMessage`, but the campaign worker only sends the campaign's ordinary text and variables. Campaign persistence does not include an approved template name, language, or component parameters.

**Impact**

Proactive marketing messages may fail outside the customer-service window because WhatsApp requires an approved message template for business-initiated messages. The current campaign UI/API does not provide the approved template data needed for those sends.

**Required fix**

1. Add a campaign message mode: free-form (only where permitted) or approved WhatsApp template.
2. Persist the template name, language code, and typed component parameters.
3. Validate template configuration before launching a campaign.
4. Pass `templateMessage` through the worker to the Cloud API provider.
5. Keep text-template interpolation separate from Meta template parameter construction.
6. Add tests for header/body/button parameters and provider payload serialization.

**Acceptance criteria**

- Template campaign sends use `type: template` and the persisted template data.
- Missing/invalid template configuration is rejected before campaign launch.
- Free-form sends are not used when the business messaging policy requires an approved template.

---

### TNY-033 — Webhook delivery-status updates are incomplete and counters can drift

**Priority:** P2  
**Area:** Messaging analytics / delivery status  
**Affected files:**
- `src/routes/webhooks.ts`
- `src/modules/messaging/webhook.ts`
- `src/db/schema/messaging.ts`
- `src/db/schema/campaigns.ts`
- `src/modules/campaigns/repository.ts`

**Observed behavior**

The webhook parser extracts `sent`, `delivered`, `read`, and `failed`, but the route only persists `failed` updates. When a failed callback arrives, it updates the message log and campaign send status, but does not reconcile campaign success/failure counters. The same callback can also be delivered more than once.

**Impact**

Delivery analytics may not reflect what Meta actually reported. Duplicate callbacks or delayed failure callbacks can cause inconsistent states and counts.

**Required fix**

1. Define the status lifecycle (`accepted`, `sent`, `delivered`, `read`, `failed`) and which state is used for campaign success metrics.
2. Persist provider status timestamps and provider message IDs.
3. Make webhook processing idempotent using provider message ID + status/timestamp or a dedicated webhook-event table with a unique key.
4. Apply only valid forward transitions; handle late or duplicated callbacks without regressing state incorrectly.
5. Reconcile campaign aggregates transactionally or derive them from send rows.
6. Do not automatically retry a provider-confirmed failure unless retry rules explicitly classify it as retryable.

**Acceptance criteria**

- Duplicate callback processing does not change counts twice.
- `sent`, `delivered`, `read`, and `failed` states are persisted.
- A delayed failure callback cannot incorrectly mark a later valid state without following the documented transition rules.
- Campaign counters match the underlying recipient rows after reconciliation.

---

### TNY-034 — Daily staff stamp limit check is not concurrency-safe

**Priority:** P2  
**Area:** Stamping / quota enforcement  
**Affected files:**
- `src/modules/stamps/service.ts`
- `src/modules/stamps/repository.ts`
- `src/db/schema/transactions.ts`
- `tests/unit/modules/stamps/`
- Integration tests using PostgreSQL

**Observed behavior**

The service reads the staff member's daily stamp count and checks the limit before `executeStampTransaction()` opens its transaction. Two simultaneous requests can both read the same count, pass the limit check, then both record stamps.

**Impact**

Daily limits can be exceeded during concurrent activity, even though each individual request passed the pre-check.

**Required fix**

1. Move the daily count check and stamp write into one transaction.
2. Serialize daily-limit updates using a staff/day counter row, an advisory lock, or another appropriate PostgreSQL locking strategy.
3. Ensure the staff profile remains active and the branch assignment is valid at the time of the transactional operation, or document the authorization consistency boundary.
4. Preserve idempotency while ensuring a replay does not consume the daily limit twice.

**Acceptance criteria**

- A PostgreSQL integration test launches concurrent stamp requests at the limit boundary.
- The total committed quantity never exceeds the configured daily limit.
- Replaying the same idempotency key does not increase the count.
- Tests include multiple cards and multiple branches for the same staff member.

---

### TNY-035 — Idempotency replay occurs before branch authorization

**Priority:** P2  
**Area:** Authorization / transaction data disclosure  
**Affected files:**
- `src/modules/stamps/service.ts`
- `tests/unit/modules/stamps/authorization.test.ts`

**Observed behavior**

`issueStamps()` and `redeemReward()` check for an existing idempotency key and return the existing transaction/card details before verifying that the caller is assigned to the transaction's branch. A user who obtains or guesses another branch's idempotency key may be able to retrieve transaction/card metadata.

**Impact**

Potential cross-branch data disclosure inside the same business, and potentially a mismatch between the replayed operation and the new request.

**Required fix**

1. Load the existing transaction and validate its business, branch, card, and transaction type against the current request.
2. Enforce branch authorization before returning any transaction/card data.
3. Ensure the idempotency key is scoped to the intended operation and request parameters, not merely business ID + key.
4. Return a replay response only if the existing transaction matches the same logical request.

**Acceptance criteria**

- A staff member cannot replay a key belonging to an unassigned branch.
- A stamp key cannot be used as a redemption replay key (and vice versa).
- An idempotency replay returns the existing transaction only after all relevant access checks pass.

---

### TNY-036 — WhatsApp Cloud API version is pinned to `v21.0`

**Priority:** P2  
**Area:** External API lifecycle  
**Affected files:**
- `src/modules/messaging/providers/cloudapi.ts`
- `src/config/env.ts`
- `tests/unit/modules/messaging/`

**Observed behavior**

The provider defaults to Graph API `v21.0`. At the time of this audit, the version is approaching its published expiration date (21 January 2027). The version is hardcoded as a default and is not exposed through the environment schema.

**Impact**

The WhatsApp integration may break after version retirement or when API behavior changes. Unplanned upgrades can also cause payload compatibility issues.

**Required fix**

1. Add a validated `WHATSAPP_GRAPH_API_VERSION` setting.
2. Select a currently supported version based on Meta's official version lifecycle documentation at implementation time.
3. Add provider contract tests for send and template payloads against the selected version.
4. Record API version changes in release notes and monitor Meta deprecation announcements.

**Acceptance criteria**

- No Graph API version is scattered or hardcoded across provider code.
- Production configuration reports the selected version.
- Contract tests pass for text and approved-template messages.
- A scheduled dependency/API lifecycle review is documented.

---

## 3. Previous audit items — updated status

The following table summarizes the original 20 findings based on the latest source reviewed. “Fixed” means the reviewed implementation appears to address the original finding; it does not mean the full live production system has been independently verified.

| Previous ID | Original finding | Latest assessment | Notes |
|---|---|---|---|
| TNY-001 | Fail-open tenant/business validation | Fixed | Missing/suspended business now rejects; database errors are not swallowed. |
| TNY-002 | Staff profile lookup fallback could widen access | Fixed | Manager/employee must have an active staff profile. |
| TNY-003 | Empty branch list bypassed stamp authorization | Fixed | Empty assignment now denies branch operations. |
| TNY-004 | Missing staff profile bypassed daily stamp limit | Fixed | Active profile is required for non-owner stamping. |
| TNY-005 | UTC-only daily limit boundary | Partial | Business timezone added, but negative-offset calculation remains incorrect (TNY-030). |
| TNY-006 | Campaign enqueue could be lost | Partial | PostgreSQL outbox path exists; QStash path remains non-durable (TNY-027). |
| TNY-007 | Campaign recipients not atomically claimed | Partial | `SKIP LOCKED` claims exist; incorrect stale clock and no claim lease remain (TNY-025). |
| TNY-008 | Stuck PostgreSQL jobs | Partial | Expired leases recovered; no heartbeat/ownership fencing (TNY-028). |
| TNY-009 | Memory job backend allowed in production | Fixed | Production config rejects `memory`. |
| TNY-010 | Fake wallet in production | Fixed | Production uses unavailable-wallet behavior when credentials are missing/invalid. |
| TNY-011 | Fake storage in production | Fixed | Production uses unavailable storage when Cloudinary is not configured. |
| TNY-012 | Manual WhatsApp link counted as sent | Fixed | Manual sends use `awaiting_manual_action`. |
| TNY-013 | WhatsApp template/webhook handling incomplete | Partial | Template support added at provider level; campaign integration and strict webhook enforcement remain (TNY-023, TNY-032, TNY-033). |
| TNY-014 | WAHA/Baileys naming and production behavior | Fixed | WAHA bridge is explicit and blocked in production. |
| TNY-015 | Secrets context used directly in workflow `if` | Fixed | Secrets are mapped into step environment variables. |
| TNY-016 | Incorrect production container lookup | Fixed | Compose service discovery is dynamic. |
| TNY-017 | Missing staging deploy hook silently skips | Partial / intentional policy choice | Current workflow warns and exits successfully. This is safe only if a skipped staging deployment cannot be mistaken for a completed deployment. |
| TNY-018 | Neon recovery branch failure ignored | Partial | Missing Neon credentials now skip successfully, which remains unacceptable for production (TNY-029). |
| TNY-019 | Node version mismatch | Fixed | Docker, CI, and package engine now align on Node 22. |
| TNY-020 | Role authority ambiguity | Addressed in design/code | Decision record documents authority. Verify behavior under all admin and organization APIs during integration testing. |

---

## 4. Remediation plan

Implement the work in small, reviewable pull requests. Do not combine unrelated deployment, security, and campaign changes into one large release.

### Batch 0 — Establish a reproducible baseline

**Goal:** Ensure every subsequent fix is tested against the actual current branch.

Tasks:

1. Record the exact `main` commit and ensure the working tree is clean.
2. Run the repository's existing checks:

```bash
npm ci
npm run format:check
npm run lint
npm run typecheck
npm run build
npm run test:unit
npm run db:migrate
npm run test:integration
```

3. Verify the newest commit's GitHub Actions CI and Deploy results, not only the claims in `GATES.md`.
4. Capture the complete failed job logs for any red workflow.
5. Build a staging environment with real Neon, Redis/Upstash, Cloudinary, and Meta test credentials. Keep secrets out of logs and committed files.

**Exit gate:** A reproducible baseline with CI status and the exact deployment configuration documented.

### Batch 1 — Fix deployment and migration safety

**Issues:** TNY-021, TNY-029  
**Suggested PR:** `fix(deploy): make production migrations and recovery fail-safe`

Tasks:

1. Set `JOB_RUNNER_BACKEND=postgres` explicitly in the production migration step.
2. Add a CI test that launches compiled migrations under the production config.
3. Require Neon recovery credentials for production.
4. Create and verify the recovery branch before applying production migrations.
5. Make staging skip behavior visible as `skipped`, not indistinguishable from a successful deploy.
6. Document expand/contract migration compatibility and database recovery.
7. Test first deployment, normal deployment, migration failure, health-check failure, image rollback, and database recovery in staging.

**Exit gate:** Production workflow cannot reach migration without a verified recovery point; production migration starts with valid production configuration.

### Batch 2 — Secure and validate messaging providers

**Issues:** TNY-022, TNY-023  
**Suggested PR:** `fix(messaging): enforce production provider and webhook security`

Tasks:

1. Reject console messaging in production.
2. Require a configured provider and validate Cloud API credentials at startup.
3. Remove the hardcoded webhook verification token.
4. Require the Meta app secret for signed POST callbacks.
5. Verify HMAC against the exact raw body for every production callback.
6. Add tests for missing secrets, malformed signatures, changed body, valid signatures, and provider selection.
7. Audit logs for recipient/message data and redact sensitive values.

**Exit gate:** No production environment can silently log messages as delivered or accept unsigned Meta webhook requests.

### Batch 3 — Make campaign sending bounded and concurrency-safe

**Issues:** TNY-024, TNY-025, TNY-026  
**Suggested PR:** `fix(campaigns): add recipient retry limits and lease-safe processing`

Tasks:

1. Add recipient retry metadata and a terminal-failure state.
2. Implement a clear retry classification (transient vs permanent).
3. Add recipient claim timestamps, lease expiry, and claim tokens.
4. Recover only expired claims, not rows with old `createdAt` values.
5. Require claim ownership for send status updates.
6. Move campaign completion to a transactional state reconciliation method.
7. Ensure `awaiting_manual_action` is not reported as delivered.
8. Add tests for 50+ recipients, more than one worker, slow providers, crashes, duplicate jobs, and permanent failures.

**Exit gate:** Every campaign reaches a stable terminal state; no recipient is retried indefinitely or sent twice due to concurrent claims.

### Batch 4 — Make background job processing durable for every backend

**Issues:** TNY-027, TNY-028  
**Suggested PR:** `fix(jobs): add durable QStash outbox and job lease fencing`

Tasks:

1. Persist job/outbox events inside the same database transaction as campaign state changes.
2. Implement a QStash outbox publisher with safe retries and dispatch-state tracking.
3. Add a reconciliation job for campaigns with pending sends but no active job.
4. Add job lease renewal and ownership tokens.
5. Fence completion/retry/failure writes by the active claim token.
6. Add operational visibility for failed and repeatedly retried jobs.
7. Ensure handlers are idempotent because distributed queues provide at-least-once delivery semantics.

**Exit gate:** A QStash outage or worker restart does not lose campaign work, and stale workers cannot overwrite newer job claims.

### Batch 5 — Fix timezone and stamping correctness

**Issues:** TNY-030, TNY-034, TNY-035  
**Suggested PR:** `fix(stamps): enforce timezone-safe limits and authorize idempotent replays`

Tasks:

1. Replace the timezone conversion algorithm and add global timezone test cases.
2. Move daily count enforcement into the database transaction that records the stamp.
3. Use a per-staff/per-business-day counter or an appropriate transaction/advisory lock.
4. Preserve idempotency semantics under concurrency.
5. Enforce branch and operation authorization before returning replay results.
6. Verify that an idempotency key cannot replay another transaction type or mismatched request.

**Exit gate:** Timezone day boundaries are correct for positive and negative offsets; concurrent stamping cannot exceed the configured daily limit; replay does not disclose unauthorized transaction data.

### Batch 6 — Complete the supported messaging features

**Issues:** TNY-031, TNY-032, TNY-033, TNY-036  
**Suggested PRs:**
- `feat(messaging): implement SMS provider or disable SMS channel`
- `feat(campaigns): support approved WhatsApp templates`
- `fix(webhooks): reconcile Meta delivery states idempotently`
- `chore(messaging): configure supported Graph API version`

Tasks:

1. Remove SMS from advertised channels until a real SMS provider is configured, or implement one with a complete test suite.
2. Add approved WhatsApp template persistence and campaign dispatch.
3. Implement delivery-state storage and idempotent webhook event processing.
4. Reconcile campaign counters from send records or update them transactionally.
5. Configure a supported Graph API version through validated environment configuration.
6. Test text, template, failure, delivery, read, duplicate callback, and delayed callback scenarios.

**Exit gate:** Every advertised messaging channel actually delivers through that channel; campaign metrics reflect provider-confirmed states; Graph API version is configurable and supported.

### Batch 7 — Full release validation

**Goal:** Prove the system is safe to pilot with real businesses.

Tasks:

1. Run formatting, lint, typecheck, build, unit, integration, and Docker build checks.
2. Run migrations against a disposable Neon branch and verify rollback/recovery procedures.
3. Perform staging tests with at least two API instances to exercise distributed locks and claims.
4. Simulate QStash outage, Cloud API timeout, duplicate webhook callbacks, invalid webhook signatures, slow campaign delivery, process restart, and job lease expiry.
5. Verify no secrets, full message bodies, or unnecessary customer personal data appear in logs.
6. Verify the production health endpoint checks required dependencies and readiness.
7. Complete an end-to-end pilot checklist before enabling real customer messaging.

**Exit gate:** All P0/P1 issues are closed, tests pass on the final commit, staging deployment/recovery is demonstrated, and external providers are verified with real test credentials.

---

## 5. Pull request breakdown

| PR | Scope | Issues | Depends on |
|---|---|---|---|
| PR 1 | Production migration config and mandatory recovery | TNY-021, TNY-029 | Batch 0 |
| PR 2 | Production messaging provider validation and webhook authentication | TNY-022, TNY-023 | Batch 0 |
| PR 3 | Bounded campaign retries and recipient claim leases | TNY-024, TNY-025 | Batch 0 |
| PR 4 | Correct campaign completion and aggregate state | TNY-026 | PR 3 |
| PR 5 | Durable QStash outbox and job fencing | TNY-027, TNY-028 | PR 3/4 |
| PR 6 | Timezone conversion, atomic daily limits, replay authorization | TNY-030, TNY-034, TNY-035 | Batch 0 |
| PR 7 | Disable or implement SMS | TNY-031 | PR 2 |
| PR 8 | WhatsApp approved templates | TNY-032 | PR 2 |
| PR 9 | Idempotent webhook status reconciliation | TNY-033 | PR 2, PR 8 |
| PR 10 | Graph API version configuration | TNY-036 | PR 2 |

Each PR should include its own migration (if needed), unit tests, PostgreSQL integration tests for concurrency/locking behavior, and a short note in `GATES.md` with the exact command and result. Do not mark an item complete based only on static inspection or a test that mocks the database behavior without exercising PostgreSQL semantics.

---

## 6. Required regression test matrix

| Area | Test scenario | Expected result |
|---|---|---|
| Production config | `NODE_ENV=production`, missing `JOB_RUNNER_BACKEND` | Fails with a clear config error; workflow supplies `postgres` |
| Production config | `MESSAGING_PROVIDER=console` | Rejected |
| Production config | Cloud API selected, token/phone ID missing | Rejected or provider explicitly unavailable; never fake-success |
| Webhook security | No app secret | Production webhook disabled or configuration fails |
| Webhook security | Missing/invalid signature | HTTP 401 |
| Webhook security | Valid HMAC over raw body | Accepted |
| Campaign retries | 50 permanent failures | Worker terminates; no endless loop |
| Campaign retries | Transient provider failure | Bounded retry with backoff |
| Campaign claims | Concurrent workers | No duplicate claim for an unexpired lease |
| Campaign claims | Slow send exceeding five minutes | Active claim remains owned or safely renewed |
| Campaign completion | Another worker still has `sending` rows | Campaign remains `sending` |
| QStash | Publish unavailable after DB commit | Outbox retains work and retries later |
| Job runner | Handler exceeds lease duration | Heartbeat keeps lease; stale worker is fenced |
| Timezone | New York winter/summer | Correct local midnight UTC instants |
| Timezone | India/Australia half-hour offsets | Correct local midnight UTC instants |
| Stamp quota | Concurrent requests at daily limit | Committed stamps never exceed the configured limit |
| Idempotency | Replay key from unassigned branch | HTTP 403; no data disclosed |
| Idempotency | Wrong transaction type/request | Rejected; no unrelated transaction returned |
| SMS | SMS channel without SMS provider | Validation rejects before queueing |
| WhatsApp templates | Approved template campaign | Meta template payload is sent with correct components |
| Webhook statuses | Duplicate/late callbacks | Idempotent, valid state transition; counters remain correct |
| Deployment | Neon recovery branch cannot be created | Production migration is blocked |
| Recovery | Failed application health check after schema change | Documented compatible rollback/recovery succeeds in staging |

---

## 7. Release checklist

### Code and configuration

- [ ] All P0/P1 findings TNY-021 through TNY-029 are fixed.
- [ ] P2 findings TNY-030 through TNY-036 are fixed or explicitly removed from the supported feature set.
- [ ] Production uses an explicitly selected messaging provider.
- [ ] Production webhook endpoints require valid signature verification.
- [ ] Production job runner uses `postgres` or `qstash`, never `memory`.
- [ ] Production migrations require a verified recovery point.

### Testing

- [ ] `npm run format:check`
- [ ] `npm run lint`
- [ ] `npm run typecheck`
- [ ] `npm run build`
- [ ] `npm run test:unit`
- [ ] `npm run db:migrate` against a disposable database/branch
- [ ] `npm run test:integration`
- [ ] Docker image builds successfully
- [ ] Multi-instance campaign/job concurrency tests pass against PostgreSQL
- [ ] Latest GitHub Actions CI run passes on the exact release commit

### Staging and operations

- [ ] Staging migration and deployment succeed with production-like environment variables.
- [ ] Recovery branch creation is verified.
- [ ] Image rollback is tested.
- [ ] Database recovery procedure is rehearsed.
- [ ] Meta webhook signature and status callback flow is tested.
- [ ] WhatsApp provider sends only through a real configured test/business account.
- [ ] Monitoring alerts for failed jobs, stalled campaigns, provider errors, and webhook failures are configured.
- [ ] Pilot onboarding and incident contacts are documented.

---

## 8. Important audit limitations

This was a remote source-code review of the latest GitHub `main` branch and the changes since the previous baseline. It did not include:

- Running the latest checkout locally against a real Neon database and Redis/Upstash instance.
- Confirming the latest commit's complete GitHub Actions run and all deployment job logs.
- Verifying live production/staging secrets or external service account configuration.
- Sending real WhatsApp messages or exercising a live Meta webhook subscription.
- Performing a real production database restore or rollback.
- A complete manual audit of every endpoint and every frontend-to-backend flow.

The repository's `GATES.md` reports 1,264 passing tests and successful static checks. Treat those as repository-recorded evidence until the exact latest commit's CI run independently confirms them. A passing unit suite does not by itself prove multi-instance PostgreSQL locking, provider behavior, live deployment, or disaster recovery.

---

## 9. Definition of done

Tany should be considered ready for a controlled production pilot only when:

1. All P0/P1 issues are fixed and covered by tests that exercise the relevant behavior.
2. All advertised features work with their actual providers; no mock/console provider can masquerade as a real delivery.
3. Campaigns and background jobs are bounded, recoverable, and safe under retries and multiple server instances.
4. Authentication, tenant isolation, branch scope, and replay authorization remain fail-closed.
5. Database migration/recovery and application rollback have been rehearsed in staging.
6. CI passes on the exact release commit and the deployment workflow has been exercised with the real target environment configuration.
7. Monitoring, alerting, and an operational runbook exist for failed jobs, campaign stalls, webhook issues, and provider outages.

**Do not close a finding because a commit message claims it is fixed. Close it only when the code change, regression test, and required environment-level verification are all complete.**
