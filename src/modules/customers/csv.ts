import type { Customer } from '@/db/schema/customers.js';

const FORMULA_TRIGGERS = ['=', '+', '-', '@', '\t', '\r'];

/**
 * Sanitizes and escapes a single CSV cell value according to RFC 4180
 * with mitigation against CSV Formula Injection (CWE-1236).
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  let str = String(value);

  // CSV Formula Injection mitigation:
  // If the cell begins with formula characters, prefix with an apostrophe.
  if (str.length > 0 && FORMULA_TRIGGERS.includes(str[0]!)) {
    str = `'${str}`;
  }

  // If the string contains comma, quote, or newline, escape internal quotes and wrap in quotes.
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

/**
 * Generates an RFC 4180 compliant CSV string from an array of customers.
 */
export function generateCustomersCsv(customers: Customer[]): string {
  const headers = [
    'ID',
    'Name',
    'Phone',
    'Notes',
    'Marketing Consent',
    'Consent Date',
    'Created At',
  ];

  const rows: string[] = [headers.join(',')];

  for (const customer of customers) {
    const row = [
      sanitizeCsvCell(customer.id),
      sanitizeCsvCell(customer.name),
      sanitizeCsvCell(customer.phone),
      sanitizeCsvCell(customer.notes ?? ''),
      sanitizeCsvCell(customer.marketingConsent ? 'true' : 'false'),
      sanitizeCsvCell(customer.consentAt ? customer.consentAt.toISOString() : ''),
      sanitizeCsvCell(customer.createdAt.toISOString()),
    ];
    rows.push(row.join(','));
  }

  // End with trailing CRLF / LF per standard
  return `${rows.join('\r\n')}\r\n`;
}
