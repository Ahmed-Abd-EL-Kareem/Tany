import { BadRequestError } from '@/platform/errors.js';

export type BrandRadius = 'none' | 'sm' | 'md' | 'lg' | 'full';
export type BrandFontKey =
  'cairo' | 'alexandria' | 'tajawal' | 'almarai' | 'noto_sans_arabic' | 'inter' | 'system';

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

export interface ThemeTokenInputs {
  primaryColor: string;
  secondaryColor?: string | null;
  accentColor?: string | null;
  backgroundColor: string;
  textColor: string;
  radius: BrandRadius;
  fontKey: BrandFontKey;
}

export interface ThemeTokens extends Record<string, unknown> {
  primary: string;
  primaryHover: string;
  primaryActive: string;
  primaryForeground: string;
  primarySoft: string;
  primarySoftForeground: string;
  secondary?: string;
  secondaryHover?: string;
  secondaryActive?: string;
  secondaryForeground?: string;
  secondarySoft?: string;
  accent?: string;
  accentHover?: string;
  accentActive?: string;
  accentForeground?: string;
  accentSoft?: string;
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  border: string;
  radius: BrandRadius;
  radiusValue: string;
  fontKey: BrandFontKey;
  fontFamily: string;
}

export const RADIUS_VALUES: Record<BrandRadius, string> = {
  none: '0px',
  sm: '4px',
  md: '8px',
  lg: '12px',
  full: '9999px',
};

export const FONT_FAMILIES: Record<BrandFontKey, string> = {
  cairo: "'Cairo', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  alexandria: "'Alexandria', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  tajawal: "'Tajawal', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  almarai: "'Almarai', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  noto_sans_arabic:
    "'Noto Sans Arabic', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  inter: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  system: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
};

/**
 * Converts R, G, B integers (0-255) to uppercase 6-digit hex string (#RRGGBB).
 */
export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (val: number): number => Math.min(255, Math.max(0, Math.round(val)));
  const toHex = (val: number): string => clamp(val).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Mixes two hex colors by linear interpolation in sRGB color space.
 * weight is the fraction of colorB (0 = 100% colorA, 1 = 100% colorB).
 */
export function mixColors(colorA: string, colorB: string, weight: number): string {
  const clampedWeight = Math.min(1, Math.max(0, weight));
  const rgbA = hexToRgb(colorA);
  const rgbB = hexToRgb(colorB);

  const r = rgbA.r * (1 - clampedWeight) + rgbB.r * clampedWeight;
  const g = rgbA.g * (1 - clampedWeight) + rgbB.g * clampedWeight;
  const b = rgbA.b * (1 - clampedWeight) + rgbB.b * clampedWeight;

  return rgbToHex(r, g, b);
}

/**
 * Returns either candidateA (#FFFFFF) or candidateB (#000000) based on
 * which candidate yields the highest WCAG contrast against the given background.
 */
export function getReadableForeground(
  backgroundHex: string,
  candidateA = '#FFFFFF',
  candidateB = '#000000',
): string {
  const normBg = normalizeHex(backgroundHex);
  const ratioA = getContrastRatio(candidateA, normBg);
  const ratioB = getContrastRatio(candidateB, normBg);

  return ratioA >= ratioB ? candidateA : candidateB;
}

/**
 * Computes hover and active shades for a base color.
 * Darkens light colors, lightens dark colors.
 */
function deriveInteractiveShades(baseColor: string): { hover: string; active: string } {
  const luminance = getRelativeLuminance(baseColor);
  if (luminance > 0.4) {
    return {
      hover: mixColors(baseColor, '#000000', 0.12),
      active: mixColors(baseColor, '#000000', 0.2),
    };
  }

  return {
    hover: mixColors(baseColor, '#FFFFFF', 0.12),
    active: mixColors(baseColor, '#FFFFFF', 0.2),
  };
}

/**
 * Pure deterministic generator for derived theme tokens.
 */
export function deriveThemeTokens(input: ThemeTokenInputs): ThemeTokens {
  const primary = normalizeHex(input.primaryColor);
  const background = normalizeHex(input.backgroundColor);
  const text = normalizeHex(input.textColor);

  const primaryShades = deriveInteractiveShades(primary);
  const primaryForeground = getReadableForeground(primary);
  const primarySoft = mixColors(background, primary, 0.12);
  const primarySoftForeground = getContrastRatio(primary, primarySoft) >= 4.5 ? primary : text;

  const tokens: ThemeTokens = {
    primary,
    primaryHover: primaryShades.hover,
    primaryActive: primaryShades.active,
    primaryForeground,
    primarySoft,
    primarySoftForeground,
    background,
    surface: mixColors(background, text, 0.03),
    text,
    textMuted: mixColors(background, text, 0.45),
    border: mixColors(background, text, 0.15),
    radius: input.radius,
    radiusValue: RADIUS_VALUES[input.radius] ?? '8px',
    fontKey: input.fontKey,
    fontFamily:
      FONT_FAMILIES[input.fontKey] ??
      "'Cairo', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  };

  if (input.secondaryColor) {
    const secondary = normalizeHex(input.secondaryColor);
    const secondaryShades = deriveInteractiveShades(secondary);
    tokens.secondary = secondary;
    tokens.secondaryHover = secondaryShades.hover;
    tokens.secondaryActive = secondaryShades.active;
    tokens.secondaryForeground = getReadableForeground(secondary);
    tokens.secondarySoft = mixColors(background, secondary, 0.12);
  }

  if (input.accentColor) {
    const accent = normalizeHex(input.accentColor);
    const accentShades = deriveInteractiveShades(accent);
    tokens.accent = accent;
    tokens.accentHover = accentShades.hover;
    tokens.accentActive = accentShades.active;
    tokens.accentForeground = getReadableForeground(accent);
    tokens.accentSoft = mixColors(background, accent, 0.12);
  }

  return tokens;
}

export const DEFAULT_BRAND_THEME_TOKENS: ThemeTokens = deriveThemeTokens({
  primaryColor: '#18181B',
  secondaryColor: '#71717A',
  accentColor: '#0284C7',
  backgroundColor: '#FFFFFF',
  textColor: '#09090B',
  radius: 'md',
  fontKey: 'cairo',
});
