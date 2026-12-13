import fs from 'node:fs';
import path from 'node:path';
import prettier from 'prettier';
import '@/routes/index.js';
import { buildOpenApiDocument } from '@/platform/openapi.js';

export async function exportOpenApiSpec(
  outPath: string = path.resolve(process.cwd(), 'openapi.json'),
): Promise<void> {
  const doc = buildOpenApiDocument({ serverUrl: 'http://localhost:4000' });
  const rawJson = `${JSON.stringify(doc, null, 2)}\n`;
  const prettierConfig = (await prettier.resolveConfig(outPath)) ?? {};
  const formatted = await prettier.format(rawJson, {
    ...prettierConfig,
    filepath: outPath,
    endOfLine: 'lf',
  });

  fs.writeFileSync(outPath, formatted, 'utf-8');
}

await exportOpenApiSpec();
process.exit(0);
