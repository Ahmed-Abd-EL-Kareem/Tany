import { z } from 'zod';
import '@/platform/openapi.js';

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1).openapi({ example: 1 }),
  limit: z.coerce.number().int().min(1).max(100).default(20).openapi({ example: 20 }),
});

export interface PaginationParams {
  page: number;
  limit: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export const paginationMetaSchema = z.object({
  page: z.number().int().openapi({ example: 1 }),
  limit: z.number().int().openapi({ example: 20 }),
  total: z.number().int().openapi({ example: 45 }),
  totalPages: z.number().int().openapi({ example: 3 }),
});

export function buildPaginationMeta(total: number, params: PaginationParams): PaginationMeta {
  const page = Math.max(1, params.page);
  const limit = Math.max(1, params.limit);
  const totalPages = Math.ceil(total / limit);

  return {
    page,
    limit,
    total,
    totalPages,
  };
}
