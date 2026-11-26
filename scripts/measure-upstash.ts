import { createRedisClient, checkRedisHealth, closeRedis } from '@/platform/redis.js';
import { recordVelocity } from '@/platform/anomaly.js';
import { recordFailedAttempt, isLockedOut, resetFailedAttempts } from '@/middleware/lockout.js';
import { PostgresJobRunner } from '@/platform/job-runner.js';
import { config } from '@/config/env.js';
import { closeDb, db } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { eq } from 'drizzle-orm';

async function main() {
  const redis = createRedisClient(config.REDIS_URL);

  console.log('--- Measuring Upstash Redis Command Usage ---');
  let commandCalls = 0;

  // Instrument sendCommand / call on ioredis instance to count exact wire commands sent per workflow
  const origSendCommand = redis.sendCommand.bind(redis);
  redis.sendCommand = ((command: unknown, ...args: unknown[]) => {
    commandCalls += 1;
    return origSendCommand(command as never, ...(args as []));
  }) as typeof redis.sendCommand;

  const health = await checkRedisHealth(redis);
  const afterHealth = commandCalls;

  // 1) Simulate 10 stamping velocity + rate limit Lua checks
  commandCalls = 0;
  for (let i = 0; i < 10; i++) {
    await recordVelocity({
      redisClient: redis,
      key: `bench:stamp:card:${i}`,
      windowSeconds: 60,
    });
  }
  const tenStampVelocityCmds = commandCalls;

  // 2) Simulate lockout record + check + reset cycle
  commandCalls = 0;
  await recordFailedAttempt({
    redisClient: redis,
    keyPrefix: 'bench_auth',
    identifier: 'bench-user@tany.eg',
    maxAttempts: 5,
    windowSeconds: 60,
  });
  await isLockedOut(redis, 'bench_auth', 'bench-user@tany.eg');
  await resetFailedAttempts(redis, 'bench_auth', 'bench-user@tany.eg');
  const lockoutCycleCmds = commandCalls;

  // 3) Simulate analytics cache SET + GET
  commandCalls = 0;
  await redis.set('bench:analytics:biz_1', JSON.stringify({ visits: 42 }), 'EX', 60);
  await redis.get('bench:analytics:biz_1');
  await redis.del('bench:analytics:biz_1');
  const cacheCycleCmds = commandCalls;

  // Clean up benchmark velocity keys
  const keys = Array.from({ length: 10 }, (_, i) => `bench:stamp:card:${i}`);
  if (keys.length > 0) {
    await redis.del(...keys);
  }

  // 4) Verify PostgresJobRunner against live Neon Postgres (0 Redis commands!)
  commandCalls = 0;
  const pgRunner = new PostgresJobRunner({ kickOnEnqueue: false });
  let executed = false;
  pgRunner.registerHandler<{ probe: string }>('bench.probe', async (payload) => {
    executed = payload.probe === 'ok';
  });
  const job = await pgRunner.enqueue('bench.probe', { probe: 'ok' });
  await pgRunner.processPendingBatch();
  await db.delete(schema.backgroundJobs).where(eq(schema.backgroundJobs.id, job.id));
  const pgJobRedisCmds = commandCalls;

  console.log(
    JSON.stringify(
      {
        upstashHealth: health,
        connectAndPingCmds: afterHealth,
        tenStampVelocityCmds,
        cmdsPerVelocityCheck: tenStampVelocityCmds / 10,
        lockoutCycleCmds,
        cacheCycleCmds,
        postgresJobExecuted: executed,
        postgresJobRedisCmds: pgJobRedisCmds,
      },
      null,
      2,
    ),
  );

  await closeRedis(redis);
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
