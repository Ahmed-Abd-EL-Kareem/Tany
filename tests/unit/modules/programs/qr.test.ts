import { describe, it, expect } from 'vitest';
import { buildProgramJoinUrl, generateQrCode } from '@/modules/programs/qr.js';

describe('Program QR Generator Utility', () => {
  describe('buildProgramJoinUrl', () => {
    it('constructs correct join URL from base and slug', () => {
      const url = buildProgramJoinUrl('morning-coffee', 'https://tany.app');
      expect(url).toBe('https://tany.app/join/morning-coffee');
    });

    it('handles trailing slash on base URL gracefully', () => {
      const url = buildProgramJoinUrl('morning-coffee', 'https://tany.app/');
      expect(url).toBe('https://tany.app/join/morning-coffee');
    });

    it('safely encodes Arabic or non-ASCII characters in slug', () => {
      const url = buildProgramJoinUrl('قهوة-الصباح', 'https://tany.app');
      expect(url).toBe(`https://tany.app/join/${encodeURIComponent('قهوة-الصباح')}`);
    });
  });

  describe('generateQrCode', () => {
    it('generates a valid PNG Buffer by default with PNG magic bytes', async () => {
      const targetUrl = 'https://tany.app/join/morning-coffee';
      const qr = await generateQrCode(targetUrl);

      expect(qr.format).toBe('png');
      expect(qr.mimeType).toBe('image/png');
      expect(Buffer.isBuffer(qr.data)).toBe(true);

      const buffer = qr.data as Buffer;
      // Check PNG signature: 0x89 0x50 0x4E 0x47 (ASCII for \x89PNG)
      expect(buffer[0]).toBe(0x89);
      expect(buffer[1]).toBe(0x50);
      expect(buffer[2]).toBe(0x4e);
      expect(buffer[3]).toBe(0x47);
    });

    it('generates a valid SVG XML string when format is svg', async () => {
      const targetUrl = 'https://tany.app/join/morning-coffee';
      const qr = await generateQrCode(targetUrl, { format: 'svg' });

      expect(qr.format).toBe('svg');
      expect(qr.mimeType).toBe('image/svg+xml');
      expect(typeof qr.data).toBe('string');

      const svg = qr.data as string;
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');
      expect(svg).toContain('<path');
    });

    it('respects custom size and margin options', async () => {
      const targetUrl = 'https://tany.app/join/morning-coffee';
      const qrSmall = await generateQrCode(targetUrl, { format: 'png', size: 128, margin: 1 });
      const qrLarge = await generateQrCode(targetUrl, { format: 'png', size: 1024, margin: 4 });

      expect(Buffer.isBuffer(qrSmall.data)).toBe(true);
      expect(Buffer.isBuffer(qrLarge.data)).toBe(true);
      expect((qrLarge.data as Buffer).length).toBeGreaterThan((qrSmall.data as Buffer).length);
    });

    it('supports different error correction levels', async () => {
      const targetUrl = 'https://tany.app/join/morning-coffee';
      const qrL = await generateQrCode(targetUrl, { errorCorrectionLevel: 'L' });
      const qrH = await generateQrCode(targetUrl, { errorCorrectionLevel: 'H' });

      expect(Buffer.isBuffer(qrL.data)).toBe(true);
      expect(Buffer.isBuffer(qrH.data)).toBe(true);
    });
  });
});
