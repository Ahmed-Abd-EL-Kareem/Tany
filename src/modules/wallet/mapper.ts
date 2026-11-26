import type { Program } from '@/db/schema/programs.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { Card } from '@/db/schema/cards.js';
import type { WalletClassPayload, WalletObjectPayload } from './types.js';

export function sanitizeIdentifier(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_.-]/g, '_');
}

export function formatGoogleClassId(
  issuerId: string,
  classPrefix: string,
  programId: string,
): string {
  const sanitizedPrefix = sanitizeIdentifier(classPrefix);
  const sanitizedProgId = sanitizeIdentifier(programId.replace(/-/g, '_'));
  return `${issuerId}.${sanitizedPrefix}_${sanitizedProgId}`;
}

export function formatGoogleObjectId(
  issuerId: string,
  classPrefix: string,
  cardId: string,
): string {
  const sanitizedPrefix = sanitizeIdentifier(classPrefix);
  const sanitizedCardId = sanitizeIdentifier(cardId.replace(/-/g, '_'));
  return `${issuerId}.${sanitizedPrefix}_${sanitizedCardId}`;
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

export interface MapObjectParams {
  card: Card;
  customer?: { name?: string | null } | null;
  classId: string;
  issuerId: string;
  classPrefix: string;
}

export function mapCardToWalletObject(params: MapObjectParams): WalletObjectPayload {
  const { card, customer, classId, issuerId, classPrefix } = params;
  const objectId = formatGoogleObjectId(issuerId, classPrefix, card.id);

  return {
    id: objectId,
    classId,
    state: 'ACTIVE',
    barcodeValue: card.publicId,
    barcodeAltText: card.publicId,
    customerName: customer?.name || undefined,
    loyaltyPoints: {
      balance: card.stamps,
      label: 'Stamps',
    },
    secondaryLoyaltyPoints: {
      balance: card.rewardsAvailable,
      label: 'Rewards',
    },
  };
}
