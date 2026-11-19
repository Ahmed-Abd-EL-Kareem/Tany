import { pgTable, text, timestamp, integer, jsonb, uniqueIndex } from 'drizzle-orm/pg-core';
import { businesses } from './business.js';

export const businessBrand = pgTable(
  'business_brand',
  {
    id: text('id').primaryKey(),
    businessId: text('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    primaryColor: text('primary_color').notNull(),
    secondaryColor: text('secondary_color'),
    accentColor: text('accent_color'),
    backgroundColor: text('background_color').default('#FFFFFF').notNull(),
    textColor: text('text_color').default('#09090B').notNull(),
    radius: text('radius').default('md').notNull(),
    fontKey: text('font_key').default('cairo').notNull(),
    logoUrl: text('logo_url'),
    logoDarkUrl: text('logo_dark_url'),
    faviconUrl: text('favicon_url'),
    themeTokens: jsonb('theme_tokens').$type<Record<string, unknown>>().default({}).notNull(),
    version: integer('version').default(1).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('business_brand_business_id_unique').on(table.businessId)],
);

export type BusinessBrand = typeof businessBrand.$inferSelect;
export type NewBusinessBrand = typeof businessBrand.$inferInsert;
