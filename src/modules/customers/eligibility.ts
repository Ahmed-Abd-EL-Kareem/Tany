import { isValidEgyptianPhone } from '@/platform/phone.js';
import type { Customer } from '@/db/schema/customers.js';

/**
 * Evaluates whether a customer is currently eligible for marketing communications.
 *
 * Rules:
 * 1. Must have explicit marketing consent (marketingConsent === true)
 * 2. Must not be soft-deleted (deletedAt === null)
 * 3. Must have a valid phone number
 */
export function isCustomerEligibleForMarketing(
  customer: Pick<Customer, 'marketingConsent' | 'deletedAt' | 'phone'>,
): boolean {
  if (!customer.marketingConsent) {
    return false;
  }

  if (customer.deletedAt !== null && customer.deletedAt !== undefined) {
    return false;
  }

  if (!customer.phone || typeof customer.phone !== 'string') {
    return false;
  }

  return isValidEgyptianPhone(customer.phone);
}
