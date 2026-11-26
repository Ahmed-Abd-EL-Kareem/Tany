# Phase 9: Performance and Resilience Load Test Benchmark Report

**Date:** 2026-11-26  
**Phase:** Phase 9 (PDPL Compliance, Abuse Prevention, and Hardening)  
**Step:** 9.6 (Performance & Resilience Verification)  
**Tooling:** `scripts/load-test.ts` (`npm run test:load`)  

---

## 1. Executive Summary

As part of Step 9.6, a comprehensive programmatic high-concurrency load test suite was developed and executed against the Tany API. The suite validates latency percentiles (p50, p95, p99), throughput (RPS), and error rates across the platform's most latency-critical and high-volume paths:
1. **Health Baseline:** `GET /api/v1/health`
2. **Customer Self-Enrollment:** `POST /api/v1/public/join/:programSlug`
3. **Cashier Stamping Hotspot:** `POST /api/v1/stamps`

All performance and resilience gates **PASSED** with **0 internal server errors (500s)** and **0 race-condition anomalies**.

---

## 2. Test Environment & Configuration

- **Host Operating System:** Windows 10/11 Pro (Local Node v24.21.0, TypeScript via `tsx`)
- **Database Engine:** PostgreSQL 16 (Docker container on port 5434)
- **Cache & Rate Limiting:** Redis 7 (Docker container on port 6379)
- **API Runtime:** Express 4.x with async router, Drizzle ORM, Better Auth session authentication
- **Concurrency Harness:** Custom async pipeline in `scripts/load-test.ts` utilizing native `fetch`, high-resolution timers (`process.hrtime.bigint()`), and connection reuse.

---

## 3. Benchmark Results Summary

| Scenario | Reqs | Concurrency | RPS | p50 (ms) | p95 (ms) | p99 (ms) | 500s | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **GET /api/v1/health (Baseline)** | 100 | 10 | **552.0** | 14.3 | 53.6 | 58.9 | **0** | **PASS** |
| **POST /api/v1/public/join/{slug}** | 100 | 15 | **54.8** | 252.4 | 427.8 | 563.3 | **0** | **PASS** |
| **POST /api/v1/stamps (Cashier Hotspot)** | 100 | 10 | **59.6** | 156.4 | 224.7 | 283.7 | **0** | **PASS** |

### Status Code Distribution:
- `GET /api/v1/health`: 100 requests &rarr; **100% `200 OK`**
- `POST /api/v1/public/join/{slug}`: 100 requests &rarr; **100% `201 Created`**
- `POST /api/v1/stamps`: 100 requests &rarr; **100% `200 OK`**

---

## 4. Key Architectural Findings & Resilience Highlights

### A. ACID Row-Level Locking During Cashier Stamping
- Stamping utilizes PostgreSQL `SELECT ... FOR UPDATE` row-level locks on the `cards` table within atomic transactions.
- Under high concurrency (10 parallel cashier workers stamping cards across a multi-register customer queue), transactions serialize cleanly without database deadlocks, stale reads, or stamp inflation.
- p95 latency remained at **224.7ms** with 0 errors across 100 consecutive operations.

### B. Customer Enrollment Concurrency & Race Condition Resilience
- Customer self-enrollment performs multi-table atomic operations (phone normalization, phone hashing via HMAC-SHA256, customer record creation/retrieval, loyalty card generation, privacy consent logging, and audit tracking).
- Implemented defensive handling in `CardsService.issueOrGetCard` catching PostgreSQL `23505` duplicate key conflicts on `cards_program_customer_unique` to return the existing card idempotently when concurrent requests enroll the same customer.
- p95 latency was **427.8ms** at 15 concurrent workers with **100% successful card issuance (`201 Created`)**.

### C. Rate Limiting and Privacy Preservation
- Rate limit keys hash Egyptian phone numbers using SHA-256 (`rl:join_phone:<sha256>`), ensuring zero raw PII is stored in Redis key spaces.
- Client IP rotation in the test suite verifies reverse-proxy header parsing (`trust proxy` settings in Express) without triggering false-positive lockouts.

---

## 5. SLA & Production Readiness Checklist

- [x] **Zero 500 Errors:** 0 unhandled exceptions across 300 heavy requests.
- [x] **Sub-100ms Health Check:** p95 = 53.6ms (well within the 100ms SLA).
- [x] **Sub-500ms Core Business Transactions:** Stamping p95 = 224.7ms; Join p95 = 427.8ms.
- [x] **Repeatable CLI Script:** `npm run test:load` executes autonomously against ephemeral or local dev servers.
- [x] **Disaster Recovery Runbook:** Documented in `docs/operations/backup-restore-drill.md` establishing RTO (<15 min) and RPO (<5 min).
