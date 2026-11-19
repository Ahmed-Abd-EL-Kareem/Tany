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
  createGetBrandHandler,
  createUpdateBrandHandler,
  getBrandHandler,
  updateBrandHandler,
} from './controller.js';
export {
  fontKeySchema,
  radiusSchema,
  hexColorSchema,
  themeTokensSchema,
  brandProfileSchema,
  updateBrandSchema,
  brandResponseSchema,
  type BrandFontKey,
  type BrandRadius,
  type BrandProfileDto,
  type UpdateBrandInput,
  type ThemeTokensDto,
} from './schemas.js';

import './openapi.js';
