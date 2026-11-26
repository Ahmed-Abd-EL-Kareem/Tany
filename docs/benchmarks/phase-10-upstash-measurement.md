# Phase 10.2: Upstash Command Measurement & Queue Architecture

**Date:** 2026-11-26  
**Step:** 10.2 (Upstash and queue verification)  
**Measurement Script:** `scripts/measure-upstash.ts`  
**Target Redis:** Upstash TLS (`rediss://just-coral-220106.upstash.io:6379`)  
**Target Postgres:** Neon Production (`ep-shy-river-bdnuzo6p-pooler.c-8.us-east-2.aws.neon.tech`)

---

## 1. Measured Upstash Redis Command Usage

| Operation | Measured Commands | Notes |
|---|---|---|
| Initial connect + `PING` health check | `5` | One-time per connection (`INFO` readyCheck + `PING`) |
| Rate limit / stamping velocity / anomaly Lua (`recordVelocity`) | `1` / call | Atomic Lua `EVAL` (`INCRBY` + conditional `EXPIRE`) |
| Brute-force lockout cycle (`recordFailedAttempt` + `isLockedOut` + `resetFailedAttempts`) | `3` / cycle | 1 Lua + 1 `TTL` + 1 `DEL` |
| Analytics branch cache (`SET EX` + `GET` + `DEL`) | `3` / cycle | 60s TTL cache |
| `PostgresJobRunner` enqueue + claim + complete (`background_jobs`) | `0` Redis commands | Durable execution via Neon Postgres |

### Projected Monthly Upstash Free-Tier Budget
- Assuming **1,000 stamps/day** + **500 public joins/day** + **500 auth/analytics calls/day**:
  - ~3,000–5,000 Redis commands/day (~90k–150k commands/month), comfortably within Upstash's 500k free-tier monthly command limit.
- **Why BullMQ is NOT used on Upstash free tier:** BullMQ workers continuously poll Redis streams/lists (`BZPOPMIN`, `EVALSHA` stalled checks every few seconds per worker), generating millions of idle Redis commands/month even with zero shop traffic.

## 2. Queue & Job Runner Decision

Implemented `JobRunner` abstraction in [src/platform/job-runner.ts](../../src/platform/job-runner.ts) supporting three backends via `JOB_RUNNER_BACKEND`:
1. `memory` (`InProcessJobRunner`): Default for local dev and Vitest tests.
2. `postgres` (`PostgresJobRunner`): Default production runner (`background_jobs` table with `FOR UPDATE SKIP LOCKED` atomic claiming and exponential-backoff retries). Uses **0 Upstash Redis commands**.
3. `qstash` (`QStashJobRunner`): HTTP push queue via Upstash QStash (`@upstash/qstash`) delivering signed requests to `POST /api/v1/internal/jobs` (`Upstash-Signature` verified via `Receiver`). Ready once a public HTTPS `API_BASE_URL` is deployed in Step 10.3.
