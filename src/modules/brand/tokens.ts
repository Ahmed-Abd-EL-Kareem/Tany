import { hexToRgb, getRelativeLuminance, getContrastRatio, normalizeHex } from './wcag.js';
import type { BrandFontKey, BrandRadius } from './schemas.js';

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
    // Light color: darken on hover and active
    return {
      hover: mixColors(baseColor, '#000000', 0.12),
      active: mixColors(baseColor, '#000000', 0.2),
    };
  }

  // Dark color: lighten on hover and active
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
