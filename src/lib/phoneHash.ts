import { isValidNigerianPhone, normalizeNigerianPhone } from './constants';

/**
 * Computes a lowercase SHA-256 hex digest of a normalized +234 phone number
 * strictly in memory so raw phone numbers and address books are never stored
 * in the contact lookup directory.
 */
export async function hashNormalizedPhone(normalizedPhone: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalizedPhone.trim());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface ParsedContact {
  name: string;
  normalizedPhone: string;
}

/**
 * Parses a vCard (.vcf) file strictly in memory and normalizes Nigerian numbers to +234 format.
 */
export function parseVcfContacts(vcfText: string): ParsedContact[] {
  const cards = vcfText.split(/BEGIN:VCARD/i);
  const results: ParsedContact[] = [];
  const seen = new Set<string>();

  for (const card of cards) {
    if (!card.trim()) continue;
    const fnMatch = card.match(/^FN(?:;[^:]*)?:(.+)$/im);
    const nMatch = card.match(/^N(?:;[^:]*)?:([^;\r\n]*);([^;\r\n]*)/im);
    const name = (fnMatch?.[1] || `${nMatch?.[2] || ''} ${nMatch?.[1] || ''}`).trim() || 'Saved Contact';

    const telMatches = card.matchAll(/^TEL(?:;[^:]*)?:(.+)$/gim);
    for (const match of telMatches) {
      const normalized = normalizeNigerianPhone(match[1].trim());
      if (isValidNigerianPhone(normalized) && !seen.has(normalized)) {
        seen.add(normalized);
        results.push({ name, normalizedPhone: normalized });
      }
    }
  }

  return results;
}

export function roomSlugFromState(stateName: string): string {
  if (stateName === 'FCT (Abuja)') return 'fct-abuja';
  return stateName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildDmThreadId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}
