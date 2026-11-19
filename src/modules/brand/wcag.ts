import { BadRequestError } from '@/platform/errors.js';

const HEX_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * Normalizes 3 or 6 digit hex color strings to a standard uppercase #RRGGBB.
 */
export function normalizeHex(input: string): string {
  if (!input || typeof input !== 'string') {
    throw new BadRequestError('Invalid hex color format');
  }

  const trimmed = input.trim();
  if (!HEX_REGEX.test(trimmed)) {
    throw new BadRequestError(`Invalid hex color: "${input}". Must be in #RGB or #RRGGBB format.`);
  }

  const hex = trimmed.slice(1).toUpperCase();
  if (hex.length === 3) {
    const r = hex[0];
    const g = hex[1];
    const b = hex[2];
    return `#${r}${r}${g}${g}${b}${b}`;
  }

  return `#${hex}`;
}

export function isValidHex(input: string): boolean {
  if (!input || typeof input !== 'string') return false;
  return HEX_REGEX.test(input.trim());
}

export interface RGB {
  r: number;
  g: number;
  b: number;
}

/**
 * Converts a valid hex color string to sRGB components (0-255).
 */
export function hexToRgb(hex: string): RGB {
  const normalized = normalizeHex(hex);
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return { r, g, b };
}

/**
 * Calculates WCAG 2.1 relative luminance for a given hex color.
 * Result is in the range [0, 1] where 0 is darkest black and 1 is lightest white.
 */
export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);

  const calculateChannel = (value: number): number => {
    const sRGB = value / 255;
    return sRGB <= 0.04045 ? sRGB / 12.92 : Math.pow((sRGB + 0.055) / 1.055, 2.4);
  };

  const rLum = calculateChannel(r);
  const gLum = calculateChannel(g);
  const bLum = calculateChannel(b);

  return 0.2126 * rLum + 0.7152 * gLum + 0.0722 * bLum;
}

/**
 * Computes the WCAG 2.1 contrast ratio between two hex colors.
 * Return value is in the range [1, 21] rounded to 2 decimal places.
 */
export function getContrastRatio(colorA: string, colorB: string): number {
  const lumA = getRelativeLuminance(colorA);
  const lumB = getRelativeLuminance(colorB);

  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);

  const ratio = (lighter + 0.05) / (darker + 0.05);
  return Number(ratio.toFixed(2));
}

/**
 * Asserts that the contrast between two colors meets or exceeds the required threshold.
 * Throws BadRequestError if the check fails.
 */
export function assertContrast(
  foreground: string,
  background: string,
  minRatio = 4.5,
  contextLabel = 'text and background',
): void {
  const normFg = normalizeHex(foreground);
  const normBg = normalizeHex(background);
  const ratio = getContrastRatio(normFg, normBg);

  if (ratio < minRatio) {
    throw new BadRequestError(
      `WCAG contrast requirement failed: contrast ratio between ${normFg} and ${normBg} is ${ratio}:1 for ${contextLabel}, which is below the minimum required ratio of ${minRatio}:1.`,
    );
  }
}
