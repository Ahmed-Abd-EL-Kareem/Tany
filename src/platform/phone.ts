import { BadRequestError } from './errors.js';

/**
 * Normalizes Egyptian mobile phone numbers to standard E.164 format (+201[0125]XXXXXXXX).
 *
 * Supported formats:
 * - 01012345678, 01112345678, 01212345678, 01512345678
 * - +201012345678, 00201012345678, 201012345678
 * - Formatted strings with spaces, hyphens, parentheses: "(010) 1234-5678"
 * - Arabic-Indic numerals: "٠١٠١٢٣٤٥٦٧٨"
 */
export function normalizeEgyptianPhone(phone: string): string {
  if (!phone || typeof phone !== 'string') {
    throw new BadRequestError('Phone number is required and must be a string');
  }

  // 1. Convert Arabic-Indic digits (٠-٩) to ASCII digits (0-9)
  const arabicIndicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  let cleaned = phone.trim();
  for (let i = 0; i < 10; i++) {
    cleaned = cleaned.replaceAll(arabicIndicDigits[i], String(i));
  }

  // 2. Strip all non-digit and non-plus characters
  cleaned = cleaned.replace(/[^\d+]/g, '');

  // 3. Handle international prefixes
  if (cleaned.startsWith('0020')) {
    cleaned = `+20${cleaned.slice(4)}`;
  } else if (cleaned.startsWith('20') && cleaned.length === 12) {
    cleaned = `+${cleaned}`;
  } else if (cleaned.startsWith('01') && cleaned.length === 11) {
    cleaned = `+20${cleaned.slice(1)}`;
  } else if (cleaned.startsWith('1') && cleaned.length === 10) {
    cleaned = `+20${cleaned}`;
  }

  // 4. Validate against E.164 Egyptian mobile specification: +20 1[0125] xxxxxxxx (13 chars total)
  const egyptianMobileRegex = /^\+201[0125][0-9]{8}$/;
  if (!egyptianMobileRegex.test(cleaned)) {
    throw new BadRequestError(
      'Invalid Egyptian mobile phone number. Must be a valid Vodafone, Orange, Etisalat, or WE number',
    );
  }

  return cleaned;
}

export function isValidEgyptianPhone(phone: string): boolean {
  try {
    normalizeEgyptianPhone(phone);
    return true;
  } catch {
    return false;
  }
}
