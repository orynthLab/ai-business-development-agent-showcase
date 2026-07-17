import { toIsoDate } from '../core/date';
import type { CompanyRecord } from '../types/company';

/** The fields known unconditionally at discovery time (docs/03-search-engine-company-discovery.md). */
export interface NewCompanyCandidate {
  companyName: string;
  website: string;
  country: string;
  /** '' if the discovery source didn't report an industry. */
  industry?: string;
  /** '' if the discovery source didn't report an employee range. */
  employeeRange?: string;
}

/**
 * Builds a brand-new `CompanyRecord` for a company the Upsert Service has
 * never seen before: every "not yet known" column gets its documented
 * default (see src/types/company.ts), and the lifecycle columns are set
 * per docs/08-google-sheet-crm.md ("First Found"/"Last Seen" = today,
 * "Times Found" = 1, `Status = 'New'`, `Manual Action = 'None'`).
 */
export function createNewCompanyRecord(
  candidate: NewCompanyCandidate & { rootDomain: string },
  now: Date,
): CompanyRecord {
  const today = toIsoDate(now);

  return {
    companyName: candidate.companyName,
    rootDomain: candidate.rootDomain,
    website: candidate.website,
    country: candidate.country,
    industry: candidate.industry ?? '',
    employeeRange: candidate.employeeRange ?? '',
    businessSummary: '',
    detectedProblems: '',
    bestMatchingService: '',
    primaryContactAngle: '',
    opportunityReason: '',
    leadScore: null,
    priority: null,
    decisionMaker: '',
    role: '',
    businessEmail: '',
    linkedIn: '',
    status: 'New',
    manualAction: 'None',
    emailCount: 0,
    emailStatus: 'Pending',
    gmailMessageId: '',
    gmailThreadId: '',
    firstContactDate: null,
    lastContactDate: null,
    nextFollowUpDate: null,
    firstFound: today,
    lastSeen: today,
    timesFound: 1,
    emailSubject: '',
    emailBody: '',
    linkedInMessage: '',
    tags: [],
    userNotes: '',
    aiNotes: '',
    activityLog: '',
  };
}
