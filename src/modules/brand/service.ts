import { requireTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import { generateUuid } from '@/platform/ids.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { brandRepository, type BrandRepository } from './repository.js';
import { normalizeHex, assertContrast } from './wcag.js';
import { deriveThemeTokens } from './tokens.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { UpdateBrandInput } from './schemas.js';

export interface BrandServiceDependencies {
  repository?: BrandRepository;
  getTenantContext?: () => TenantContext;
  idGenerator?: () => string;
  eventBus?: TypedEventBus;
}

export class BrandService {
  private repository: BrandRepository;
  private getTenantContext: () => TenantContext;
  private idGenerator: () => string;
  private eventBus: TypedEventBus;

  constructor(deps: BrandServiceDependencies = {}) {
    this.repository = deps.repository ?? brandRepository;
    this.getTenantContext = deps.getTenantContext ?? requireTenantContext;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.eventBus = deps.eventBus ?? defaultEventBus;
  }

  async getBrand(): Promise<BusinessBrand> {
    const { businessId } = this.getTenantContext();
    const existing = await this.repository.findByBusinessId(businessId);

    if (existing) {
      return existing;
    }

    // Default brand template for shops that have not configured custom branding yet
    const now = new Date();
    const defaultTokens = deriveThemeTokens({
      primaryColor: '#18181B',
      secondaryColor: '#71717A',
      accentColor: '#0284C7',
      backgroundColor: '#FFFFFF',
      textColor: '#09090B',
      radius: 'md',
      fontKey: 'cairo',
    });

    return {
      id: `default_${businessId}`,
      businessId,
      primaryColor: '#18181B',
      secondaryColor: '#71717A',
      accentColor: '#0284C7',
      backgroundColor: '#FFFFFF',
      textColor: '#09090B',
      radius: 'md',
      fontKey: 'cairo',
      logoUrl: null,
      logoDarkUrl: null,
      faviconUrl: null,
      themeTokens: defaultTokens,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateBrand(input: UpdateBrandInput): Promise<BusinessBrand> {
    const { businessId } = this.getTenantContext();

    // 1. Normalize hex codes
    const primary = normalizeHex(input.primaryColor);
    const background = normalizeHex(input.backgroundColor);
    const text = normalizeHex(input.textColor);
    const secondary = input.secondaryColor ? normalizeHex(input.secondaryColor) : null;
    const accent = input.accentColor ? normalizeHex(input.accentColor) : null;

    // 2. Validate WCAG 2.1 AA Contrast Ratios
    // Text on background: minimum 4.5:1
    assertContrast(text, background, 4.5, 'text on page background');
    // Primary on background (buttons/borders/accents): minimum 3.0:1
    assertContrast(primary, background, 3.0, 'primary color on page background');

    // 3. Look up existing brand
    const existing = await this.repository.findByBusinessId(businessId);

    // 4. Check if brand properties actually changed
    const isChanged =
      !existing ||
      existing.primaryColor !== primary ||
      existing.secondaryColor !== secondary ||
      existing.accentColor !== accent ||
      existing.backgroundColor !== background ||
      existing.textColor !== text ||
      existing.radius !== input.radius ||
      existing.fontKey !== input.fontKey;

    // Version increments only on actual changes
    const newVersion = existing ? (isChanged ? existing.version + 1 : existing.version) : 1;

    // 5. Derive deterministic theme tokens
    const themeTokens = deriveThemeTokens({
      primaryColor: primary,
      secondaryColor: secondary,
      accentColor: accent,
      backgroundColor: background,
      textColor: text,
      radius: input.radius,
      fontKey: input.fontKey,
    });

    // 6. Upsert brand record
    const saved = await this.repository.upsert({
      id: existing ? existing.id : this.idGenerator(),
      businessId,
      primaryColor: primary,
      secondaryColor: secondary,
      accentColor: accent,
      backgroundColor: background,
      textColor: text,
      radius: input.radius,
      fontKey: input.fontKey,
      themeTokens,
      version: newVersion,
    });

    // 7. Emit brand.updated domain event on change
    if (isChanged) {
      await this.eventBus.emit('brand.updated', {
        businessId,
        version: newVersion,
      });
    }

    return saved;
  }
}

export const brandService = new BrandService();
