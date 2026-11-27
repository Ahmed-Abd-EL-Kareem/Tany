import { runSmokeSuite } from '@/platform/smoke-client.js';

interface CliOptions {
  baseUrl: string;
  origin?: string;
  checkDocsDisabled: boolean;
  json: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  let baseUrl = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:4000';
  let origin = process.env.SMOKE_ORIGIN;
  let checkDocsDisabled = process.env.SMOKE_CHECK_DOCS_DISABLED === 'true';
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--url' && argv[i + 1]) {
      baseUrl = argv[i + 1]!;
      i += 1;
    } else if (arg?.startsWith('--url=')) {
      baseUrl = arg.slice('--url='.length);
    } else if (arg === '--origin' && argv[i + 1]) {
      origin = argv[i + 1]!;
      i += 1;
    } else if (arg?.startsWith('--origin=')) {
      origin = arg.slice('--origin='.length);
    } else if (arg === '--check-docs-disabled') {
      checkDocsDisabled = true;
    } else if (arg === '--json') {
      json = true;
    }
  }

  return { baseUrl, origin, checkDocsDisabled, json };
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const report = await runSmokeSuite({
    baseUrl: opts.baseUrl,
    origin: opts.origin,
    checkDocsDisabled: opts.checkDocsDisabled,
  });

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(`\nTany Smoke Suite PASSED (${report.baseUrl}, total ${report.totalDurationMs}ms)`);
  console.log(`Run ID: ${report.runId}`);
  console.log(
    `Entities: business=${report.businessId} branch=${report.branchId} program=${report.programId} card=${report.cardPublicId}`,
  );
  console.log('\nStep timings:');
  for (const step of report.steps) {
    const detail = step.detail ? ` (${step.detail})` : '';
    console.log(
      `  [OK] ${step.step.padEnd(15)} HTTP ${step.status}  ${String(step.durationMs).padStart(7)}ms${detail}`,
    );
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`\nTany Smoke Suite FAILED: ${message}`);
  process.exit(1);
});
