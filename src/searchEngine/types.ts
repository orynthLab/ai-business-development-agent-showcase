/**
 * What a search source reports about a candidate company before any
 * qualification has happened. Deliberately looser than `NewCompanyCandidate`
 * (`src/googleSheets/newCompanyRecord.ts`) — a raw discovery result may be
 * missing fields entirely, which the qualification filter treats as
 * "unverifiable" (docs/03-search-engine-company-discovery.md).
 */
export interface RawCandidate {
  companyName: string;
  website: string;
  country?: string;
  industry?: string;
  /** Free-text as reported by the source, e.g. "11-50", "1-10", "200+". */
  employeeRange?: string;
}

/**
 * The region/company-type combination a discovery run targets, per the
 * daily rotation rule in docs/03-search-engine-company-discovery.md.
 */
export interface DiscoveryCriteria {
  region: string;
  companyType: string;
}
