# Monitoring, Error Tracking & Alerting Guide (Phase 10.5)

This guide defines Tany's zero-cost observability stack for staging and production.

---

## 1. Sentry Free Tier (Error Tracking & PII Scrubbing)

- **SDK:** `@sentry/node` initialized in [src/platform/sentry.ts](../../src/platform/sentry.ts) at server startup (`initSentry()`), flushed on graceful shutdown (`flushSentry()`).
- **Activation Rule:** Sentry initializes **only** when `SENTRY_DSN` is set to a valid `http://` or `https://` ingest URL and `NODE_ENV !== 'test'`.
- **Quota Protection:** Only unhandled `500` exceptions in [src/middleware/error-handler.ts](../../src/middleware/error-handler.ts) are sent to Sentry; expected `4xx` `AppError` responses and `SyntaxError` JSON validation failures are logged via Pino without consuming Sentry's 5,000 events/month free quota. `SENTRY_TRACES_SAMPLE_RATE` defaults to `0`.
- **PII Scrubbing (`dataCollection` PII off + `beforeSend` / `beforeBreadcrumb`):**
  - Strips `authorization`, `cookie`, `set-cookie`, `x-api-key`, `password`, `token`, `secret`, `cardToken`, `phone`, `email`, `otpCode`, `verificationToken`, and `apiKey`.
  - Strips `user.email`, `user.ip_address`, and `user.username`.
  - Masks Egyptian mobile numbers (`+201xxxxxxxxx` / `01xxxxxxxxx`), email addresses, and Bearer tokens inside error messages and breadcrumbs.

### Recommended Sentry Alert Rules (Free Tier)
1. **New Issue Alert:** Immediate email/Slack notification whenever a new unhandled exception issue is created in `environment: production`.
2. **Error Spike Alert:** Trigger alert if unhandled error events exceed **10 events in 5 minutes** in `production`.

---

## 2. Uptime Monitoring & Keep-Alive (Free Tier)

### GitHub Actions Health Probe
[.github/workflows/uptime-monitor.yml](../../.github/workflows/uptime-monitor.yml) runs every 15 minutes (`*/15 * * * *`) against repository variables `STAGING_HEALTH_URL` and `PROD_HEALTH_URL`, failing the workflow (sending GitHub failure alerts) if `/api/v1/health` does not return `200` with `"status":"ok"`.

### External Free Uptime Monitor (Recommended for 5-Minute Alerts & Render Keep-Alive)
Configure **UptimeRobot** or **Better Stack** (free tier):
- **Target URL:** `https://<host>/api/v1/health`
- **Interval:** `5 minutes` (alerts immediately on `!= 200` or `"status":"degraded"`, and keeps Render free staging awake during testing).
- **Alert Channels:** Owner email + Telegram/Discord/Slack webhook.

---

## 3. Log Retention & Disk Protection

- **Structured Logger (`pino`):** Redacts `REDACTED_PATHS` in [src/config/logger.ts](../../src/config/logger.ts) and emits JSON to `stdout` in production.
- **Oracle Cloud Always Free VM ([docker-compose.prod.yml](../../docker-compose.prod.yml)):** Uses `json-file` log driver capped at **`max-size: 10m`** and **`max-file: 5`** (50 MB max on disk per container).
- **Render Free Tier:** Retains live/recent stream logs in dashboard; long-term error history is retained in Sentry (30 days free tier) and critical business/security actions are persisted in Postgres `audit_logs` (configurable retention via `RETENTION_AUDIT_LOG_DAYS`).
