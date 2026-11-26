/**
 * High-concurrency performance and resilience load test suite for Tany API.
 * Evaluates latency percentiles (p50, p95, p99), throughput (RPS), and error rates
 * on critical paths: Public Join and Cashier Stamping.
 */
import { type Server } from 'node:http';
import { eq } from 'drizzle-orm';
import { createApp } from '../src/app.js';
import { config } from '../src/config/env.js';
import { registerBusiness } from '../src/modules/auth/register-business.js';
import { auth } from '../src/modules/auth/index.js';
import { db } from '../src/db/client.js';
import * as schema from '../src/db/schema/index.js';

interface RequestResult {
  durationMs: number;
  statusCode: number;
  error?: string;
}

interface BenchmarkStats {
  name: string;
  totalRequests: number;
  concurrency: number;
  durationSec: number;
  rps: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  minMs: number;
  maxMs: number;
  meanMs: number;
  statusCodes: Record<number, number>;
  errorRate: number;
  thresholdPassed: boolean;
}

function calculatePercentiles(latencies: number[]): {
  p50: number;
  p95: number;
  p99: number;
  min: number;
  max: number;
  mean: number;
} {
  if (latencies.length === 0) {
    return { p50: 0, p95: 0, p99: 0, min: 0, max: 0, mean: 0 };
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const mean = sorted.reduce((sum, val) => sum + val, 0) / sorted.length;

  const p50 = sorted[Math.floor(sorted.length * 0.5)];
  const p95 = sorted[Math.floor(sorted.length * 0.95)];
  const p99 = sorted[Math.floor(sorted.length * 0.99)];

  return { p50, p95, p99, min, max, mean };
}

async function runConcurrentBatch(
  totalRequests: number,
  concurrency: number,
  task: (index: number) => Promise<RequestResult>,
): Promise<RequestResult[]> {
  const results: RequestResult[] = [];
  let currentIndex = 0;

  async function worker(): Promise<void> {
    while (currentIndex < totalRequests) {
      const idx = currentIndex++;
      const result = await task(idx);
      results.push(result);
    }
  }

  const workers = Array.from({ length: concurrency }, () => worker());
  await Promise.all(workers);
  return results;
}

async function runScenario(
  name: string,
  totalRequests: number,
  concurrency: number,
  maxP95Ms: number,
  task: (index: number) => Promise<RequestResult>,
): Promise<BenchmarkStats> {
  // Warmup run (5 requests with negative offset so indices do not collide with measured requests)
  for (let i = 0; i < 5; i++) {
    await task(-1 - i);
  }

  const startTime = process.hrtime.bigint();
  const results = await runConcurrentBatch(totalRequests, concurrency, task);
  const endTime = process.hrtime.bigint();

  const totalDurationSec = Number(endTime - startTime) / 1e9;
  const latencies = results.map((r) => r.durationMs);
  const percentiles = calculatePercentiles(latencies);

  const statusCodes: Record<number, number> = {};
  let serverErrors = 0;

  for (const r of results) {
    statusCodes[r.statusCode] = (statusCodes[r.statusCode] || 0) + 1;
    if (r.statusCode >= 500 || r.statusCode === 0 || r.error) {
      serverErrors++;
    }
  }

  const errorRate = (serverErrors / totalRequests) * 100;
  const rps = totalRequests / (totalDurationSec || 1);
  const thresholdPassed = percentiles.p95 <= maxP95Ms && serverErrors === 0;

  return {
    name,
    totalRequests,
    concurrency,
    durationSec: totalDurationSec,
    rps,
    p50Ms: percentiles.p50,
    p95Ms: percentiles.p95,
    p99Ms: percentiles.p99,
    minMs: percentiles.min,
    maxMs: percentiles.max,
    meanMs: percentiles.mean,
    statusCodes,
    errorRate,
    thresholdPassed,
  };
}

async function main(): Promise<void> {
  console.log('================================================================');
  console.log('       Tany API Performance & Resilience Load Test (Step 9.6)    ');
  console.log('================================================================\n');

  // Start ephemeral server
  const app = createApp({
    ...config,
    NODE_ENV: 'test',
    CORS_ORIGINS: 'http://localhost:3000',
    TRUST_PROXY: 1,
    ENABLE_API_DOCS: false,
  });

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 4000;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Test API server listening at ${baseUrl}\n`);

  const statsList: BenchmarkStats[] = [];

  try {
    console.log('Registering test business and creating session...');
    const email = `load_${Date.now().toString(36)}@roastery.eg`;
    const regResult = await registerBusiness({
      businessName: 'Load Benchmark Roastery',
      ownerName: 'Tarek Owner',
      email,
      password: 'Password123!',
    });

    const { business, branch } = regResult.data;
    const branchId = branch.id;
    const businessId = business.id;

    // Sign in via Better Auth to obtain an authentic session cookie
    const signInRes = await auth.api.signInEmail({
      body: {
        email,
        password: 'Password123!',
      },
      asResponse: true,
    });

    if (!signInRes.ok) {
      throw new Error(
        `Failed to sign in to test account: ${signInRes.status} ${await signInRes.text()}`,
      );
    }

    const setCookies = signInRes.headers.getSetCookie();
    const sessionCookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');

    const authHeaders = {
      Cookie: sessionCookieHeader,
      'X-Business-Id': businessId,
    };

    // Create & Publish loyalty program
    const progRes = await fetch(`${baseUrl}/api/v1/programs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        name: 'Benchmark Coffee Club',
        type: 'stamps',
        stampsRequired: 10,
        rewardText: 'Free Espresso',
      }),
    });
    const progData = await progRes.json();
    if (!progRes.ok) {
      throw new Error(`Failed to create program: ${progRes.status} ${JSON.stringify(progData)}`);
    }
    const programId = progData.data.id;
    const programSlug = progData.data.slug;

    const pubRes = await fetch(`${baseUrl}/api/v1/programs/${programId}/publish`, {
      method: 'POST',
      headers: { ...authHeaders },
    });
    if (!pubRes.ok) {
      throw new Error(`Failed to publish program: ${pubRes.status} ${await pubRes.text()}`);
    }

    // Seed initial pool of cards for stamping tests (simulating multiple active customers across registers)
    const cardIds: string[] = [];
    const setupPhonePrefix = Math.floor(Math.random() * 8000 + 1000);
    for (let i = 0; i < 5; i++) {
      const joinRes = await fetch(`${baseUrl}/api/v1/public/join/${programSlug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Stamp Target Customer ${i}`,
          phone: `010${setupPhonePrefix}000${i}`,
          marketingConsent: true,
        }),
      });
      const joinData = await joinRes.json();
      if (!joinRes.ok) {
        throw new Error(`Failed to join program: ${joinRes.status} ${JSON.stringify(joinData)}`);
      }
      const pubId = joinData.data.card.publicId;
      const [cRec] = await db
        .select({ id: schema.cards.id })
        .from(schema.cards)
        .where(eq(schema.cards.publicId, pubId))
        .limit(1);
      if (cRec) cardIds.push(cRec.id);
    }

    console.log(`Setup complete. Program: ${programSlug}, Cards in pool: ${cardIds.length}\n`);

    // Scenario 1: Health Baseline
    console.log('[Scenario 1/3] Running Health Check Baseline (100 reqs, concurrency 10)...');
    const healthStats = await runScenario(
      'GET /api/v1/health (Baseline)',
      100,
      10,
      100, // max p95 threshold: 100ms
      async () => {
        const start = process.hrtime.bigint();
        try {
          const res = await fetch(`${baseUrl}/api/v1/health`);
          const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
          return { durationMs, statusCode: res.status };
        } catch (err) {
          const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
          return { durationMs, statusCode: 0, error: String(err) };
        }
      },
    );
    statsList.push(healthStats);

    // Scenario 2: Public Customer Self-Enrollment (Public Join)
    console.log('[Scenario 2/3] Running Public Join Stress Test (100 reqs, concurrency 15)...');
    const phoneRunPrefix = Math.floor(Math.random() * 8000 + 1000);
    const joinStats = await runScenario(
      'POST /api/v1/public/join/{slug}',
      100,
      15,
      1200, // max p95 threshold: 1200ms
      async (idx) => {
        const safeIdx = Math.abs(idx) % 10000;
        // Unique valid Egyptian phone (010 + 4 digits prefix + 4 digits index = exactly 11 digits)
        const phone = `010${phoneRunPrefix}${String(safeIdx).padStart(4, '0')}`;
        // Spread simulated client IPs across a pool to stay within per-IP rate limits
        const ipNum = Math.abs(idx) + 1;
        const ip = `197.34.${Math.floor(ipNum / 10) + 1}.${(ipNum % 10) + 1}`;
        const start = process.hrtime.bigint();
        try {
          const res = await fetch(`${baseUrl}/api/v1/public/join/${programSlug}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Forwarded-For': ip,
            },
            body: JSON.stringify({
              name: `Customer ${idx}`,
              phone,
              marketingConsent: true,
            }),
          });
          const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
          return { durationMs, statusCode: res.status };
        } catch (err) {
          const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
          return { durationMs, statusCode: 0, error: String(err) };
        }
      },
    );
    statsList.push(joinStats);

    // Scenario 3: Cashier Stamping Critical Path
    console.log('[Scenario 3/3] Running Cashier Stamp Hotspot (100 reqs, concurrency 10)...');
    const stampStats = await runScenario(
      'POST /api/v1/stamps (Cashier Hotspot)',
      100,
      10,
      500, // max p95 threshold: 500ms
      async (idx) => {
        const start = process.hrtime.bigint();
        try {
          const res = await fetch(`${baseUrl}/api/v1/stamps`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...authHeaders,
            },
            body: JSON.stringify({
              cardId: cardIds[Math.abs(idx) % cardIds.length],
              branchId,
              qty: 1,
              idempotencyKey: `idemp_load_${Date.now()}_${Math.abs(idx)}`,
            }),
          });
          const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
          return { durationMs, statusCode: res.status };
        } catch (err) {
          const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
          return { durationMs, statusCode: 0, error: String(err) };
        }
      },
    );
    statsList.push(stampStats);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    console.log('Load test server closed.\n');
  }

  // Print Formatted Report
  console.log(
    '========================================================================================',
  );
  console.log(
    '                               LOAD TEST RESULTS SUMMARY                                ',
  );
  console.log(
    '========================================================================================',
  );
  console.log(
    'Scenario'.padEnd(38) +
      'Reqs'.padEnd(8) +
      'RPS'.padEnd(10) +
      'p50(ms)'.padEnd(10) +
      'p95(ms)'.padEnd(10) +
      'p99(ms)'.padEnd(10) +
      '500s'.padEnd(8) +
      'Status',
  );
  console.log('-'.repeat(96));

  let allPassed = true;

  for (const s of statsList) {
    const statusText = s.thresholdPassed ? 'PASS' : 'WARN';
    if (!s.thresholdPassed) {
      allPassed = false;
    }
    console.log(
      s.name.padEnd(38) +
        String(s.totalRequests).padEnd(8) +
        s.rps.toFixed(1).padEnd(10) +
        s.p50Ms.toFixed(1).padEnd(10) +
        s.p95Ms.toFixed(1).padEnd(10) +
        s.p99Ms.toFixed(1).padEnd(10) +
        String(s.statusCodes[500] || 0).padEnd(8) +
        statusText,
    );
  }
  console.log(
    '========================================================================================\n',
  );

  console.log('Status code distribution across scenarios:');
  for (const s of statsList) {
    console.log(`- ${s.name}: ${JSON.stringify(s.statusCodes)}`);
  }

  if (allPassed) {
    console.log(
      '\nAll performance and resilience gates passed successfully! (Zero 500s, p95 within targets)',
    );
    process.exit(0);
  } else {
    console.error(
      '\nFailure: One or more scenarios reported latencies above targets or internal server errors.',
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal load test failure:', err);
  process.exit(1);
});
