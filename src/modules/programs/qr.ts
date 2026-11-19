import QRCode, { type QRCodeToBufferOptions, type QRCodeToStringOptions } from 'qrcode';
import { config } from '@/config/env.js';

export interface GenerateQrOptions {
  format?: 'png' | 'svg';
  size?: number;
  margin?: number;
  errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
}

export interface GeneratedQr {
  format: 'png' | 'svg';
  mimeType: 'image/png' | 'image/svg+xml';
  data: Buffer | string;
}

/**
 * Builds the canonical public customer join URL for a given program slug.
 */
export function buildProgramJoinUrl(
  programSlug: string,
  baseUrl: string = config.APP_BASE_URL,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanSlug = encodeURIComponent(programSlug.trim());
  return `${cleanBase}/join/${cleanSlug}`;
}

/**
 * Generates a PNG Buffer or SVG string QR code pointing to the specified URL.
 */
export async function generateQrCode(
  targetUrl: string,
  options: GenerateQrOptions = {},
): Promise<GeneratedQr> {
  const format = options.format ?? 'png';
  const margin = options.margin ?? 4;
  const errorCorrectionLevel = options.errorCorrectionLevel ?? 'M';

  if (format === 'svg') {
    const svgOptions: QRCodeToStringOptions = {
      type: 'svg',
      margin,
      errorCorrectionLevel,
      width: options.size ?? 512,
    };

    const svgString = await QRCode.toString(targetUrl, svgOptions);
    return {
      format: 'svg',
      mimeType: 'image/svg+xml',
      data: svgString,
    };
  }

  const pngOptions: QRCodeToBufferOptions = {
    type: 'png',
    margin,
    errorCorrectionLevel,
    width: options.size ?? 512,
  };

  const buffer = await QRCode.toBuffer(targetUrl, pngOptions);
  return {
    format: 'png',
    mimeType: 'image/png',
    data: buffer,
  };
}
