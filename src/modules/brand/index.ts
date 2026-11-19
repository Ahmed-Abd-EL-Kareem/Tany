export { brandRouter } from './routes.js';
export { BrandService, brandService, type BrandServiceDependencies } from './service.js';
export {
  BrandRepository,
  brandRepository,
  type BrandRepositoryDependencies,
} from './repository.js';
export {
  normalizeHex,
  isValidHex,
  hexToRgb,
  getRelativeLuminance,
  getContrastRatio,
  assertContrast,
  type RGB,
} from './wcag.js';
export {
  rgbToHex,
  mixColors,
  getReadableForeground,
  deriveThemeTokens,
  RADIUS_VALUES,
  FONT_FAMILIES,
  type ThemeTokenInputs,
  type ThemeTokens,
} from './tokens.js';
export {
  validateBrandImageFile,
  normalizeAssetType,
  MAX_UPLOAD_BYTES,
  ALLOWED_MIME_TYPES,
  type BrandAssetType,
  type FileToValidate,
} from './upload.js';
export {
  createGetBrandHandler,
  createUpdateBrandHandler,
  createUploadBrandAssetHandler,
  createGetPublicBrandHandler,
  getBrandHandler,
  updateBrandHandler,
  uploadBrandAssetHandler,
  getPublicBrandHandler,
  handleSingleUpload,
} from './controller.js';
export {
  fontKeySchema,
  radiusSchema,
  hexColorSchema,
  assetTypeSchema,
  themeTokensSchema,
  brandProfileSchema,
  updateBrandSchema,
  brandResponseSchema,
  publicBrandSchema,
  publicBrandResponseSchema,
  type BrandFontKey,
  type BrandRadius,
  type BrandProfileDto,
  type PublicBrandDto,
  type UpdateBrandInput,
  type ThemeTokensDto,
} from './schemas.js';

import './openapi.js';
