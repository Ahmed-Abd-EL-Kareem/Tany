/**
 * Safely interpolates {{variable}} placeholders within a template string.
 * Missing variables are replaced with an empty string.
 */
export function interpolateTemplate(
  template: string,
  vars: Record<string, string | number> = {},
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key) => {
    const val = vars[key];
    return val !== undefined && val !== null ? String(val) : '';
  });
}
