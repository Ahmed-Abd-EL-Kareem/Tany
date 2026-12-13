import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { parseEnv } from '@/config/env.js';

function extractApiComposeDefaultEnv(composeYaml: string): Record<string, string> {
  const lines = composeYaml.split(/\r?\n/);
  const env: Record<string, string> = {};
  let inApi = false;
  let inEnv = false;

  for (const line of lines) {
    if (/^  api:\s*$/.test(line)) {
      inApi = true;
      inEnv = false;
      continue;
    }
    if (inApi && /^  [a-zA-Z0-9_-]+:\s*$/.test(line)) {
      break;
    }
    if (inApi && /^    environment:\s*$/.test(line)) {
      inEnv = true;
      continue;
    }
    if (inApi && inEnv) {
      if (/^    [a-zA-Z0-9_-]+:/.test(line) || /^[^\s]/.test(line)) {
        inEnv = false;
        continue;
      }
      const match = line.match(/^\s{6}([A-Z0-9_]+):\s*(.+?)\s*$/);
      if (match) {
        const [, key, rawValue] = match;
        env[key] = rawValue.replace(/\$\{[^}:]+:-([^}]*)\}/g, '$1');
      }
    }
  }

  return env;
}

describe('Config / Docker Compose defaults (Round 4 Q1)', () => {
  const rootDir = process.cwd();
  const devComposePath = path.join(rootDir, 'docker-compose.yml');
  const prodComposePath = path.join(rootDir, 'docker-compose.prod.yml');

  it('provides valid development defaults in docker-compose.yml without requiring .env', () => {
    const composeYaml = fs.readFileSync(devComposePath, 'utf-8');
    const resolvedEnv = extractApiComposeDefaultEnv(composeYaml);

    const parsed = parseEnv(resolvedEnv);
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.JOB_RUNNER_BACKEND).toBe('memory');
    expect(parsed.EMAIL_PROVIDER).toBe('console');
    expect(parsed.MESSAGING_PROVIDER).toBe('console');
    expect(parsed.DATABASE_URL).toContain('@postgres:5432/');
    expect(parsed.DATABASE_URL_UNPOOLED).toContain('@postgres:5432/');
    expect(parsed.REDIS_URL).toBe('redis://redis:6379');
  });

  it('rejects dev Compose defaults if NODE_ENV is forced to production', () => {
    const composeYaml = fs.readFileSync(devComposePath, 'utf-8');
    const resolvedEnv = extractApiComposeDefaultEnv(composeYaml);

    expect(() => parseEnv({ ...resolvedEnv, NODE_ENV: 'production' })).toThrow(
      /Environment variable validation failed/,
    );
  });

  it('keeps docker-compose.prod.yml pinned to production with required env file', () => {
    const prodYaml = fs.readFileSync(prodComposePath, 'utf-8');

    expect(prodYaml).toContain('NODE_ENV: production');
    expect(prodYaml).toContain('.env.production.local');
    expect(prodYaml).toContain('required: true');
  });
});
