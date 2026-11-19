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
  createGetBrandHandler,
  createUpdateBrandHandler,
  getBrandHandler,
  updateBrandHandler,
} from './controller.js';
export {
  fontKeySchema,
  radiusSchema,
  hexColorSchema,
  brandProfileSchema,
  updateBrandSchema,
  brandResponseSchema,
  type FontKey,
  type Radius,
  type BrandProfileDto,
  type UpdateBrandInput,
} from './schemas.js';

import './openapi.js';
