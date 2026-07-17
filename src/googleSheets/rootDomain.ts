import { getDomain } from 'tldts';
import { AppError } from '../core/errors';

/**
 * Normalizes a website URL or bare hostname to the root-domain identity
 * key used for duplicate detection (docs/08-google-sheet-crm.md):
 * "company.com", "www.company.com", "blog.company.com", and
 * "careers.company.com" must all resolve to the same value.
 *
 * Uses the public suffix list (via `tldts`) rather than a naive
 * "last two labels" split, so multi-part TLDs normalize correctly —
 * e.g. "www.acme.co.uk" and "careers.acme.co.uk" both resolve to
 * "acme.co.uk", not the incorrect "co.uk".
 */
export function normalizeRootDomain(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new AppError('Cannot normalize an empty domain or URL.', 'INVALID_ROOT_DOMAIN_INPUT');
  }

  const domain = getDomain(trimmed);
  if (!domain) {
    throw new AppError(
      `"${input}" does not contain a recognized registrable domain.`,
      'INVALID_ROOT_DOMAIN_INPUT',
    );
  }

  return domain;
}
