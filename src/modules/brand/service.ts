import { requireTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import { generateUuid } from '@/platform/ids.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { defaultStorageService, type StorageService } from '@/platform/storage.js';
import { brandRepository, type BrandRepository } from './repository.js';
import { normalizeHex, assertContrast } from './wcag.js';
import { deriveThemeTokens } from './tokens.js';
import {
  validateBrandImageFile,
  normalizeAssetType,
  type BrandAssetType,
  type FileToValidate,
} from './upload.js';
import { NotFoundError } from '@/platform/errors.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type {
  UpdateBrandInput,
  PublicBrandDto,
  BrandRadius,
  BrandFontKey,
} from './schemas.js';

export interface BrandServiceDependencies {
  repository?: BrandRepository;
  getTenantContext?: () => TenantContext;
  idGenerator?: () => string;
  eventBus?: TypedEventBus;
  storageService?: StorageService;
}

export class BrandService {
  private repository: BrandRepository;
  private getTenantContext: () => TenantContext;
  private idGenerator: () => string;
  private eventBus: TypedEventBus;
  private storageService: StorageService;

  constructor(deps: BrandServiceDependencies = {}) {
    this.repository = deps.repository ?? brandRepository;
    this.getTenantContext = deps.getTenantContext ?? requireTenantContext;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.eventBus = deps.eventBus ?? defaultEventBus;
    this.storageService = deps.storageService ?? defaultStorageService;
  }

  async getBrand(explicitBusinessId?: string): Promise<BusinessBrand> {
    const businessId = explicitBusinessId ?? this.getTenantContext().businessId;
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
      logoUrl: existing ? existing.logoUrl : null,
      logoDarkUrl: existing ? existing.logoDarkUrl : null,
      faviconUrl: existing ? existing.faviconUrl : null,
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

  async uploadAsset(params: {
    file: FileToValidate;
    assetType?: BrandAssetType | string;
  }): Promise<BusinessBrand> {
    const { businessId } = this.getTenantContext();

    // 1. Validate file buffer, size, MIME type, and magic bytes
    validateBrandImageFile(params.file);
    const targetType = normalizeAssetType(params.assetType);

    // 2. Upload to Cloudinary / StorageService
    const uploadResult = await this.storageService.upload({
      buffer: params.file.buffer,
      mimetype: params.file.mimetype,
      originalFilename: params.file.originalname,
      folder: `tany/brands/${businessId}`,
      publicId: targetType,
    });

    // 3. Resolve existing or default brand
    const existing = await this.repository.findByBusinessId(businessId);
    const newVersion = existing ? existing.version + 1 : 1;

    const defaultTokens = deriveThemeTokens({
      primaryColor: '#18181B',
      secondaryColor: '#71717A',
      accentColor: '#0284C7',
      backgroundColor: '#FFFFFF',
      textColor: '#09090B',
      radius: 'md',
      fontKey: 'cairo',
    });

    const saved = await this.repository.upsert({
      id: existing ? existing.id : this.idGenerator(),
      businessId,
      primaryColor: existing ? existing.primaryColor : '#18181B',
      secondaryColor: existing ? existing.secondaryColor : '#71717A',
      accentColor: existing ? existing.accentColor : '#0284C7',
      backgroundColor: existing ? existing.backgroundColor : '#FFFFFF',
      textColor: existing ? existing.textColor : '#09090B',
      radius: existing ? existing.radius : 'md',
      fontKey: existing ? existing.fontKey : 'cairo',
      logoUrl: targetType === 'logo' ? uploadResult.url : existing ? existing.logoUrl : null,
      logoDarkUrl:
        targetType === 'logo_dark' ? uploadResult.url : existing ? existing.logoDarkUrl : null,
      faviconUrl:
        targetType === 'favicon' ? uploadResult.url : existing ? existing.faviconUrl : null,
      themeTokens: existing ? existing.themeTokens : defaultTokens,
      version: newVersion,
    });

    // 4. Emit brand.updated event
    await this.eventBus.emit('brand.updated', {
      businessId,
      version: newVersion,
    });

    return saved;
  }

  async getPublicBrandBySlug(slug: string): Promise<PublicBrandDto> {
    const result = await this.repository.findPublicBrandBySlug(slug);

    if (!result || result.business.status !== 'active') {
      throw new NotFoundError('Business not found');
    }

    const { business, brand } = result;

    if (brand) {
      return {
        name: business.name,
        slug: business.slug,
        primaryColor: brand.primaryColor,
        secondaryColor: brand.secondaryColor,
        accentColor: brand.accentColor,
        backgroundColor: brand.backgroundColor,
        textColor: brand.textColor,
        radius: brand.radius as BrandRadius,
        fontKey: brand.fontKey as BrandFontKey,
        logoUrl: brand.logoUrl,
        logoDarkUrl: brand.logoDarkUrl,
        faviconUrl: brand.faviconUrl,
        themeTokens: brand.themeTokens,
        version: brand.version,
      };
    }

    // Default brand template for active shop that has not configured custom branding yet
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
      name: business.name,
      slug: business.slug,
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
    };
  }
}

export const brandService = new BrandService();
