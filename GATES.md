# Gates: Tany Production Readiness & Audit Remediation

OWNS: src/**, tests/**, Dockerfile, docker-compose.yml, docker-compose.prod.yml, .github/workflows/**, package.json, docs/**

Scope: Complete remediation of all 7 repo audit issues (E1-E7) and 20 production readiness issues (TNY-001 through TNY-020).

## Batch 1: CI/CD Pipeline, Migration Execution & Container Rollback Baseline

- [x] G1.1: Node 22 runtime enforced in Dockerfile, engines declared in package.json
      CHECK: node -e "const pkg = require('./package.json'); const df = require('fs').readFileSync('Dockerfile', 'utf8'); if (pkg.engines?.node && df.includes('node:22-alpine')) { console.log('runtime version verified'); } else { process.exit(1); }"
      EXPECT: runtime version verified
      EVIDENCE: verified (Dockerfile node:22-alpine, package.json engines >=22.12, .nvmrc 22, .npmrc engine-strict=true)

- [x] G1.2: CLI database migration executes properly regardless of NODE_ENV setting
      CHECK: npm test -- tests/unit/db/migrate.test.ts
      EXPECT: migrate entrypoint tests passed
      EVIDENCE: verified (5 tests passed in tests/unit/db/migrate.test.ts, isMainModule case-insensitive on win32)

- [x] G1.3: GitHub Actions deploy workflow eliminates secrets in if expressions and uses dynamic Compose service discovery
      CHECK: node -e "const deploy = require('fs').readFileSync('.github/workflows/deploy.yml', 'utf8'); if (!deploy.match(/if:.*secrets\./) && deploy.includes('docker compose') && !deploy.includes('|| true')) { console.log('deploy workflow verified'); } else { process.exit(1); }"
      EXPECT: deploy workflow verified
      EVIDENCE: verified (deploy.yml syntax valid, secrets mapped in env, dynamic compose lookup for rollback)

## Batch 2: Fail-Closed Authorization & Stamp Hardening

- [x] G2.1: Business suspension and database failure in auth middleware fail closed, while exempting owners from staff profile requirement
      CHECK: npm test -- tests/unit/middleware/auth.test.ts
      EXPECT: auth middleware unit tests passed
      EVIDENCE: verified (16 tests passed in tests/unit/middleware/auth.test.ts; fails closed on missing/suspended business, propagates db errors, exempts owners from staffProfiles)

- [x] G2.2: Missing or inactive staff profile denies branch access for managers/employees; empty branch list grants zero branch access
      CHECK: npm test -- tests/unit/modules/stamps/authorization.test.ts
      EXPECT: stamp authorization unit tests passed
      EVIDENCE: verified (7 tests passed in tests/unit/modules/stamps/authorization.test.ts; empty branch list denies issuing stamps, unassigned branch denies issuance/redemption/void, inactive/missing staff profile returns 403, owner exempted)

- [x] G2.3: Daily stamp limit calculation respects IANA validated business timezone boundaries
      CHECK: npm test -- tests/unit/modules/stamps/timezone.test.ts
      EXPECT: stamp timezone unit tests passed
      EVIDENCE: verified (5 tests passed in tests/unit/modules/stamps/timezone.test.ts; validates IANA including UTC/GMT, computes midnight boundary across standard winter and DST summer, falls back cleanly to Africa/Cairo)

## Batch 3: Background Jobs & Atomic Campaign Dispatches

- [x] G3.1: Postgres background jobs recover expired processing leases without job loss and with adaptive polling
      CHECK: npm test -- tests/unit/platform/job-runner.test.ts
      EXPECT: job runner lease recovery tests passed
      EVIDENCE: verified (13 tests passed in tests/unit/platform/job-runner.test.ts; processing jobs with expired leases recovered, poison-pill jobs transitioned to failed, adaptive poll frequency with kick() support)

- [x] G3.2: Production environment rejects memory job backend
      CHECK: npm test -- tests/unit/config/env.test.ts
      EXPECT: production env validation tests passed
      EVIDENCE: verified (17 tests passed in tests/unit/config/env.test.ts; production environment with JOB_RUNNER_BACKEND=memory fails zod refine validation)

- [x] G3.3: Campaign recipients claimed atomically in batches of 50 with SKIP LOCKED and atomic job enqueue
      CHECK: npm test -- tests/unit/modules/campaigns/campaigns.worker.test.ts
      EXPECT: campaign worker atomic claim tests passed
      EVIDENCE: verified (10 tests passed in tests/unit/modules/campaigns/campaigns.worker.test.ts; claimDeliverableSends uses SKIP LOCKED, chunked into 50 recipients, outbox enqueue occurs inside db.transaction)

## Batch 4: Truthful External Providers

- [x] G4.1: Production environment cleanly soft-disables unconfigured wallet and storage with 503 instead of silent fakes
      CHECK: npm test -- tests/unit/platform/providers-production.test.ts
      EXPECT: production provider rejection tests passed
      EVIDENCE: verified (4 tests passed in tests/unit/platform/providers-production.test.ts; UnavailableWalletClient throws 503 WALLET_UNAVAILABLE in production, DisabledStorageService throws 503 STORAGE_UNAVAILABLE in production when Cloudinary is unconfigured)

- [x] G4.2: Manual WhatsApp provider reports awaiting_manual_action without marking delivery
      CHECK: npm test -- tests/unit/modules/messaging/manual-provider.test.ts
      EXPECT: manual messaging provider tests passed
      EVIDENCE: verified (2 tests passed in tests/unit/modules/messaging/manual-provider.test.ts; ManualWaMeMessagingProvider returns status awaiting_manual_action and waMeUrl, campaign worker marks send status awaiting_manual_action and does not increment successfulDelta)

- [x] G4.3: WAHA bridge provider renamed and blocked from production instantiation
      CHECK: npm test -- tests/unit/modules/messaging/waha-provider.test.ts
      EXPECT: waha provider guard tests passed
      EVIDENCE: verified (6 tests passed in tests/unit/modules/messaging/waha-provider.test.ts; WahaMessagingProvider throws ForbiddenError in production, marks simulated dev delivery with simulated: true, maintains backwards-compatible BaileysMessagingProvider alias)

## Batch 5: Architecture & Decoupling

- [x] G5.1: Zero circular dependencies across the codebase
      CHECK: npx madge --circular --extensions ts src
      EXPECT: No circular dependency found!
      EVIDENCE: verified (npx madge --circular --extensions ts src processed 231 files with 0 cycles found after extracting client.ts in wallet module)

- [x] G5.2: Unit tests execute without live Postgres or Redis services
      CHECK: npm run test:unit
      EXPECT: unit test suite passed
      EVIDENCE: verified (122 test files, 1,129 unit tests passing hermetically without live Postgres or Redis socket dependencies)

## Batch 6: Full Verification & Integration Regression

- [x] G6.1: Codebase passes strict formatting, linting, and type checking
      CHECK: npm run format:check && npm run lint && npm run typecheck
      EXPECT: checks passed
      EVIDENCE: verified (prettier check passed across all files; eslint passed with 0 errors and 7 warnings; tsc --noEmit passed with 0 errors; madge confirmed 0 circular dependencies across 231 source files)

- [x] G6.2: Complete test suite passes against Docker test services
      CHECK: npm test
      EXPECT: all tests passed
      EVIDENCE: verified (131 test files, 1,264 tests passed cleanly: 121 unit test files with 1,122 passed, 10 integration test files with 142 passed sequentially against postgres and redis test containers)

