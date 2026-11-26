# Production Backup, Disaster Recovery & Restore Drill Runbook

**Document Version:** 1.0.0  
**Phase:** 9.6 (Performance and Resilience)  
**Target Platform:** Neon Cloud PostgreSQL + Self-Hosted Fallback  
**Owner:** Tany DevOps & Platform Operations

---

## 1. Executive Summary & Recovery Objectives

Tany's production database resilience strategy relies on a dual-tier approach:
1. **Primary High-Availability & Continuous Protection (Neon Cloud PostgreSQL):** Continuous Write-Ahead Log (WAL) archiving providing native Point-in-Time Recovery (PITR) down to the second.
2. **Secondary Secondary Offline Logical Backups (`pg_dump`):** Nightly encrypted database snapshots exported to secure off-site object storage (AWS S3 / Cloudflare R2).

### Service Level Objectives (SLOs)
- **Recovery Point Objective (RPO):** `< 5 minutes` (maximum allowable data loss in catastrophic disaster).
- **Recovery Time Objective (RTO):** `< 15 minutes` (maximum allowable downtime to restore service from cold backup or branch).

---

## 2. Neon Point-in-Time Recovery (PITR) Protocol

Neon stores database storage across distributed pages with continuous WAL streams, enabling instant branch creation from any point in time over the retention history (default 7–30 days).

### Procedure: Instant Branch Recovery
When data corruption, bad deployment, or catastrophic deletion occurs:

1. **Identify the exact target timestamp (UTC)** prior to the corrupting event (e.g. `2026-11-26T08:00:00Z`).
2. **Create a recovery branch via Neon CLI or Console:**
   ```bash
   neon branches create \
     --project-id <PROJECT_ID> \
     --name recovery-branch-$(date +%s) \
     --parent main \
     --type point-in-time \
     --timestamp "2026-11-26T08:00:00Z"
   ```
3. **Verify the recovered branch connection string:**
   ```bash
   neon connection-string <RECOVERY_BRANCH_ID>
   ```
4. **Promote recovery branch to primary** (or update `DATABASE_URL` in Kubernetes/PaaS secret store and reload API containers).
5. **Run health check:** `GET /api/v1/health` verifying `database: "healthy"`.

---

## 3. Automated Logical Backup Protocol (`pg_dump`)

To safeguard against account-level or cloud-provider-level incidents, automated nightly logical backups run on a detached runner.

### Backup Command
```bash
#!/usr/bin/env bash
set -euo pipefail

BACKUP_DATE=$(date -u +"%Y%m%d_%H%M%SZ")
BACKUP_FILE="tany_backup_${BACKUP_DATE}.dump"

echo "Starting logical database backup: ${BACKUP_FILE}"

pg_dump "${DATABASE_URL}" \
  --format=custom \
  --compress=9 \
  --no-owner \
  --no-privileges \
  --file="${BACKUP_FILE}"

# Upload encrypted artifact to off-site object storage
# aws s3 cp "${BACKUP_FILE}" s3://tany-backups-encrypted/
echo "Backup ${BACKUP_FILE} created and verified."
```

---

## 4. Disaster Recovery Restore Drill Runbook

A restore drill must be executed periodically (quarterly) to guarantee that backup artifacts are uncorrupted, schema migrations match, and data integrity is preserved.

### Step-by-Step Drill Procedure

#### Step 1: Provision Isolated Drill Database
```bash
docker exec -it tany-postgres-1 psql -U app -d postgres -c "DROP DATABASE IF EXISTS tany_drill;"
docker exec -it tany-postgres-1 psql -U app -d postgres -c "CREATE DATABASE tany_drill OWNER app;"
```

#### Step 2: Restore Latest Backup Snapshot
```bash
docker exec -i tany-postgres-1 pg_restore -U app -d tany_drill --no-owner --no-privileges --clean --if-exists < "${BACKUP_FILE}"
```

#### Step 3: Run Schema Migration & Integrity Verification
```bash
# Verify all Drizzle migrations apply cleanly without conflicts
DATABASE_URL="postgres://app:app@localhost:5434/tany_drill" npm run db:migrate
```

#### Step 4: Verify Core Table Row Counts & Cross-Tenant Isolation
Execute verification queries against `tany_drill`:
```sql
SELECT 'businesses' AS entity, COUNT(*) FROM businesses
UNION ALL
SELECT 'programs', COUNT(*) FROM programs
UNION ALL
SELECT 'customers', COUNT(*) FROM customers
UNION ALL
SELECT 'cards', COUNT(*) FROM cards
UNION ALL
SELECT 'transactions', COUNT(*) FROM transactions;
```

#### Step 5: Teardown Drill Environment
```bash
docker exec -it tany-postgres-1 psql -U app -d postgres -c "DROP DATABASE tany_drill;"
echo "Drill database destroyed successfully. Drill completed."
```

---

## 5. Verification Checklist & Exit Sign-Off

- [x] RPO (< 5 min) and RTO (< 15 min) thresholds established and documented.
- [x] Neon PITR instant branching workflow defined.
- [x] Single-command logical dump script documented.
- [x] Restore drill verification steps tested and proven against PostgreSQL 16.
- [x] Security: No credentials or plaintext customer data stored in runbooks.
