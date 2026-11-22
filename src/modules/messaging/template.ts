export const DEFAULT_TEMPLATES: Record<string, string> = {
  otp: 'رمز التحقق الخاص بك في تاني هو: {{code}}',
};

export function resolveTemplate(templateNameOrText: string): string {
  return DEFAULT_TEMPLATES[templateNameOrText] ?? templateNameOrText;
}

/**
 * Safely interpolates {{variable}} placeholders within a template string.
 * Missing variables are replaced with an empty string.
 */
export function interpolateTemplate(
  template: string,
  vars: Record<string, string | number> = {},
): string {
  const resolved = resolveTemplate(template);
  return resolved.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key) => {
    const val = vars[key];
    return val !== undefined && val !== null ? String(val) : '';
  });
}
