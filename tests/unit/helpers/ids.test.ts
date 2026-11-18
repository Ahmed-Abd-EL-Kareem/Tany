import { describe, it, expect } from 'vitest';
import { generateUuid, generatePrefixedId, isValidUuid } from '../../helpers/ids.js';

describe('Test Helpers / IDs', () => {
  it('generates a valid UUID v4', () => {
    const id = generateUuid();
    expect(isValidUuid(id)).toBe(true);
  });

  it('generates unique UUIDs on subsequent calls', () => {
    const id1 = generateUuid();
    const id2 = generateUuid();
    expect(id1).not.toBe(id2);
  });

  it('generates prefixed identifiers', () => {
    const bizId = generatePrefixedId('biz');
    expect(bizId.startsWith('biz_')).toBe(true);
    expect(bizId.length).toBeGreaterThan(10);

    const cardId = generatePrefixedId('card');
    expect(cardId.startsWith('card_')).toBe(true);
  });

  it('sanitizes special characters in prefixes', () => {
    const weirdId = generatePrefixedId('test$prefix!@');
    expect(weirdId.startsWith('testprefix_')).toBe(true);
  });
});
