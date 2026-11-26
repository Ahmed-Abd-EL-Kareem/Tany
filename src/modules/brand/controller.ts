import { type Request, type Response, type NextFunction, type RequestHandler } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { brandService as defaultBrandService, type BrandService } from './service.js';
import { MAX_UPLOAD_BYTES } from './upload.js';
import { BadRequestError } from '@/platform/errors.js';

const brandSlugParamSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(1, 'Slug is required')
    .max(80, 'Slug too long')
    .regex(/^[a-z0-9\u0621-\u064a-]+$/, 'Invalid slug format'),
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
  },
});

/**
 * Middleware that wraps multer single-file upload and converts MulterError
 * (e.g. LIMIT_FILE_SIZE) into standard BadRequestError.
 */
export function handleSingleUpload(fieldName = 'file'): RequestHandler {
  const single = upload.single(fieldName);
  return (req: Request, res: Response, next: NextFunction): void => {
    single(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            return next(new BadRequestError('File size exceeds 2MB limit'));
          }
          return next(new BadRequestError(`Upload error: ${err.message}`));
        }
        return next(err);
      }
      next();
    });
  };
}

export function createGetBrandHandler(service: BrandService = defaultBrandService) {
  return async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const brand = await service.getBrand();
      res.status(200).json({ data: brand });
    } catch (error) {
      next(error);
    }
  };
}

export function createUpdateBrandHandler(service: BrandService = defaultBrandService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const brand = await service.updateBrand(req.body);
      res.status(200).json({ data: brand });
    } catch (error) {
      next(error);
    }
  };
}

export function createUploadBrandAssetHandler(service: BrandService = defaultBrandService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.file) {
        throw new BadRequestError('Upload file is required');
      }

      const assetType =
        (req.body?.assetType as string | undefined) ||
        (req.query?.assetType as string | undefined) ||
        (req.body?.type as string | undefined);

      const brand = await service.uploadAsset({
        file: {
          buffer: req.file.buffer,
          mimetype: req.file.mimetype,
          originalname: req.file.originalname,
          size: req.file.size,
        },
        assetType,
      });

      res.status(200).json({ data: brand });
    } catch (error) {
      next(error);
    }
  };
}

export function createGetPublicBrandHandler(service: BrandService = defaultBrandService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = brandSlugParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new BadRequestError('Invalid brand slug', parsed.error.flatten());
      }
      const { slug } = parsed.data;
      const brand = await service.getPublicBrandBySlug(slug);
      res.status(200).json({ data: brand });
    } catch (error) {
      next(error);
    }
  };
}

export const getBrandHandler = createGetBrandHandler();
export const updateBrandHandler = createUpdateBrandHandler();
export const uploadBrandAssetHandler = createUploadBrandAssetHandler();
export const getPublicBrandHandler = createGetPublicBrandHandler();
