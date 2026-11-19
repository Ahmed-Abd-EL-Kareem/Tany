/**
 * Normalizes text to a clean URL slug supporting both Latin and Arabic scripts.
 */
export function normalizeSlug(name: string, defaultFallback = 'shop'): string {
  if (!name || typeof name !== 'string') {
    return defaultFallback;
  }

  let slug = name.trim().toLowerCase();

  // 1. Remove Arabic diacritics (tashkeel: fatha, damma, kasra, sukun, shadda, tanween, dagger alif)
  slug = slug.replace(/[\u064B-\u065F\u0670]/g, '');

  // 2. Convert Arabic-Indic digits (٠-٩) to standard ASCII digits (0-9)
  const arabicIndicDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  for (let i = 0; i < 10; i++) {
    slug = slug.replaceAll(arabicIndicDigits[i], String(i));
  }

  // 3. Replace symbols, whitespace, and punctuation with hyphens.
  // Retain: a-z, 0-9, Arabic letters (\u0621-\u064A)
  slug = slug.replace(/[^a-z0-9\u0621-\u064A]+/g, '-');

  // 4. Collapse consecutive hyphens
  slug = slug.replace(/-+/g, '-');

  // 5. Trim leading and trailing hyphens
  slug = slug.replace(/^-+|-+$/g, '');

  return slug || defaultFallback;
}

export type SlugExistsCheck = (slug: string) => Promise<boolean> | boolean;

/**
 * Generates a unique slug, resolving collisions with -2, -3, etc.
 */
export async function generateSlug(
  name: string,
  checkExists?: SlugExistsCheck,
  defaultPrefix = 'shop',
): Promise<string> {
  let baseSlug = normalizeSlug(name, defaultPrefix);
  if (!baseSlug || baseSlug === defaultPrefix) {
    baseSlug = defaultPrefix;
  }

  if (!checkExists) {
    return baseSlug;
  }

  const baseExists = await checkExists(baseSlug);
  if (!baseExists) {
    return baseSlug;
  }

  let counter = 2;
  const maxAttempts = 100;

  while (counter <= maxAttempts) {
    const candidate = `${baseSlug}-${counter}`;
    const candidateExists = await checkExists(candidate);
    if (!candidateExists) {
      return candidate;
    }
    counter++;
  }

  // Fallback for extreme collision cases: append short timestamp suffix
  const fallback = `${baseSlug}-${Date.now().toString(36)}`;
  return fallback;
}
