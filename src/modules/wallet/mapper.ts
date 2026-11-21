import type { Program } from '@/db/schema/programs.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { WalletClassPayload } from './types.js';

export function sanitizeIdentifier(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_.-]/g, '_');
}

export function formatGoogleClassId(issuerId: string, classPrefix: string, programId: string): string {
  const sanitizedPrefix = sanitizeIdentifier(classPrefix);
  const sanitizedProgId = sanitizeIdentifier(programId.replace(/-/g, '_'));
  return `${issuerId}.${sanitizedPrefix}_${sanitizedProgId}`;
}

export interface MapClassParams {
  program: Program;
  brand?: BusinessBrand | null;
  issuerId: string;
  classPrefix: string;
}

export function mapProgramAndBrandToWalletClass(params: MapClassParams): WalletClassPayload {
  const { program, brand, issuerId, classPrefix } = params;

  // Background color priority: program design primary -> brand primary -> brand background -> default slate
  let hexBackgroundColor = '#1E293B';
  const progColor = program.design?.primaryColor;
  if (progColor && /^#([0-9A-Fa-f]{3}){1,2}$/.test(progColor)) {
    hexBackgroundColor = progColor;
  } else if (brand?.primaryColor && /^#([0-9A-Fa-f]{3}){1,2}$/.test(brand.primaryColor)) {
    hexBackgroundColor = brand.primaryColor;
  } else if (brand?.backgroundColor && /^#([0-9A-Fa-f]{3}){1,2}$/.test(brand.backgroundColor)) {
    hexBackgroundColor = brand.backgroundColor;
  }

  // Ensure 6-digit hex format with uppercase #
  if (hexBackgroundColor.length === 4) {
    hexBackgroundColor = `#${hexBackgroundColor[1]}${hexBackgroundColor[1]}${hexBackgroundColor[2]}${hexBackgroundColor[2]}${hexBackgroundColor[3]}${hexBackgroundColor[3]}`;
  }

  const classId = formatGoogleClassId(issuerId, classPrefix, program.id);

  return {
    id: classId,
    issuerName: program.name,
    programName: program.name,
    hexBackgroundColor,
    logoUrl: brand?.logoUrl || undefined,
    reviewStatus: 'UNDER_REVIEW',
  };
}
