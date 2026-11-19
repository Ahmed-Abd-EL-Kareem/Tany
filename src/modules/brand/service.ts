import { requireTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import { generateUuid } from '@/platform/ids.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { brandRepository, type BrandRepository } from './repository.js';
import { normalizeHex, assertContrast } from './wcag.js';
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
      themeTokens: {},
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

    // 3. Resolve version increment
    const existing = await this.repository.findByBusinessId(businessId);
    const newVersion = existing ? existing.version + 1 : 1;

    // 4. Upsert brand record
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
      themeTokens: existing ? existing.themeTokens : {},
      version: newVersion,
    });

    // 5. Emit brand.updated domain event
    await this.eventBus.emit('brand.updated', {
      businessId,
      version: newVersion,
    });

    return saved;
  }
}

export const brandService = new BrandService();
