import { randomUUID } from 'node:crypto';

export function generateUuid(): string {
  return randomUUID();
}

export function generatePrefixedId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_]/g, '');
  const entropy = randomUUID().replace(/-/g, '').slice(0, 16);
  return `${cleanPrefix}_${entropy}`;
}

export function isValidUuid(id: string): boolean {
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidRegex.test(id);
}
