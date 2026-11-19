import { type Request, type Response, type NextFunction } from 'express';
import { eq, and } from 'drizzle-orm';
import { registerBusiness } from './register-business.js';
import { db as defaultDb } from '@/db/client.js';
import * as schema from '@/db/schema/index.js';
import { UnauthorizedError } from '@/platform/errors.js';
import { getTenantContext } from '@/platform/tenant-context.js';
import { deriveThemeTokens } from '@/modules/brand/tokens.js';
import type { RegisterBusinessInput } from './schemas.js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';

export async function registerBusinessHandler(
  req: Request<unknown, unknown, RegisterBusinessInput>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await registerBusiness(req.body);
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export interface GetMeHandlerDependencies {
  db?: PostgresJsDatabase<typeof schema>;
}

export function createGetMeHandler(deps: GetMeHandlerDependencies = {}) {
  const db = deps.db ?? defaultDb;

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required');
      }

      const tenantContext = getTenantContext();
      const user = req.user;

      let businessData: {
        id: string;
        name: string;
        slug: string;
        status: string;
      } | null = null;

      let branchList: {
        id: string;
        name: string;
        slug: string;
      }[] = [];

      let brandData: {
        tokens: Record<string, unknown>;
        logoUrl: string | null;
        version: number;
      } | null = null;

      if (tenantContext?.businessId && tenantContext.businessId !== 'platform') {
        const [biz] = await db
          .select({
            id: schema.businesses.id,
            name: schema.businesses.name,
            slug: schema.businesses.slug,
            status: schema.businesses.status,
          })
          .from(schema.businesses)
          .where(eq(schema.businesses.id, tenantContext.businessId))
          .limit(1);

        if (biz) {
          businessData = biz;

          branchList = await db
            .select({
              id: schema.branches.id,
              name: schema.branches.name,
              slug: schema.branches.slug,
            })
            .from(schema.branches)
            .where(
              and(
                eq(schema.branches.businessId, tenantContext.businessId),
                eq(schema.branches.isActive, true),
              ),
            );

          // Fetch shop brand or generate default tokens
          try {
            const brandQuery = db
              .select({
                themeTokens: schema.businessBrand.themeTokens,
                logoUrl: schema.businessBrand.logoUrl,
                version: schema.businessBrand.version,
              })
              .from(schema.businessBrand)
              .where(eq(schema.businessBrand.businessId, tenantContext.businessId));

            const [brand] =
              typeof brandQuery?.limit === 'function' ? await brandQuery.limit(1) : [];

            if (brand) {
              brandData = {
                tokens: brand.themeTokens,
                logoUrl: brand.logoUrl,
                version: brand.version,
              };
            } else {
              const defaultTokens = deriveThemeTokens({
                primaryColor: '#18181B',
                secondaryColor: '#71717A',
                accentColor: '#0284C7',
                backgroundColor: '#FFFFFF',
                textColor: '#09090B',
                radius: 'md',
                fontKey: 'cairo',
              });
              brandData = {
                tokens: defaultTokens,
                logoUrl: null,
                version: 1,
              };
            }
          } catch {
            const defaultTokens = deriveThemeTokens({
              primaryColor: '#18181B',
              secondaryColor: '#71717A',
              accentColor: '#0284C7',
              backgroundColor: '#FFFFFF',
              textColor: '#09090B',
              radius: 'md',
              fontKey: 'cairo',
            });
            brandData = {
              tokens: defaultTokens,
              logoUrl: null,
              version: 1,
            };
          }
        }
      }

      res.json({
        data: {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            emailVerified: user.emailVerified,
            image: user.image ?? null,
          },
          role: tenantContext?.role ?? user.role,
          business: businessData,
          branches: branchList,
          brand: brandData,
        },
      });
    } catch (error) {
      next(error);
    }
  };
}

export const getMeHandler = createGetMeHandler();
