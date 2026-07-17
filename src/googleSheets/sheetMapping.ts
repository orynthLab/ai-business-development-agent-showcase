// The single place that translates between CompanyRecord (the app's
// canonical business model, src/types/company.ts) and the literal
// Google Sheets row shape (a flat object keyed by the exact column
// header strings from docs/08-google-sheet-crm.md). Every other module
// works with CompanyRecord and never touches sheet-header strings
// directly.

import { AppError } from '../core/errors';
import type {
  CompanyRecord,
  CompanyStatus,
  EmailStatus,
  IsoDateString,
  LeadPriority,
  ManualAction,
} from '../types/company';
import { parseTags, serializeTags } from './tags';

export const LEADS_SHEET_TITLE = 'Leads';

/** Column headers, in the exact order defined in docs/08-google-sheet-crm.md. */
export const LEADS_SHEET_HEADERS = [
  'Company Name',
  'Root Domain',
  'Website',
  'Country',
  'Industry',
  'Employee Range',
  'Business Summary',
  'Detected Problems',
  'Best Matching Service',
  'Primary Contact Angle',
  'Opportunity Reason',
  'Lead Score',
  'Priority',
  'Decision Maker',
  'Role',
  'Business Email',
  'LinkedIn',
  'Status',
  'Manual Action',
  'Email Count',
  'Email Status',
  'Gmail Message ID',
  'Gmail Thread ID',
  'First Contact Date',
  'Last Contact Date',
  'Next Follow-up Date',
  'First Found',
  'Last Seen',
  'Times Found',
  'Email Subject',
  'Email Body',
  'LinkedIn Message',
  'Tags',
  'User Notes',
  'AI Notes',
  'Activity Log',
] as const;

export type LeadsSheetHeader = (typeof LEADS_SHEET_HEADERS)[number];

/** The literal row shape as stored in/read from the sheet: every cell is a string. */
export type SheetRow = Record<LeadsSheetHeader, string>;

const MANUAL_ACTIONS: ManualAction[] = ['None', 'Pause', 'High Priority', 'Contact Personally', 'Do Not Contact'];
const STATUSES: CompanyStatus[] = [
  'New',
  'Needs Review',
  'Qualified',
  'Disqualified',
  'Waiting Reply',
  'Follow-up Sent',
  'Replied',
  'Closed',
];
const PRIORITIES: LeadPriority[] = ['High Priority', 'Good Lead', 'Skip'];
const EMAIL_STATUSES: EmailStatus[] = ['Pending', 'Generated', 'Sent', 'Failed', 'Needs Review', 'Replied'];

function assertOneOf<T extends string>(value: string, allowed: readonly T[], column: string): T {
  if (!allowed.includes(value as T)) {
    throw new AppError(
      `Sheet column "${column}" has value "${value}", which isn't one of: ${allowed.join(', ')}. ` +
      'The row may have been edited by hand in a way that no longer matches docs/08-google-sheet-crm.md.',
      'INVALID_SHEET_VALUE',
    );
  }
  return value as T;
}

function toIsoDateOrNull(value: string): IsoDateString | null {
  return value === '' ? null : value;
}

function toIntOrDefault(value: string, fallback: number): number {
  if (value === '') return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/** Converts a `CompanyRecord` into the flat string-keyed shape the sheet expects. */
export function toSheetRow(record: CompanyRecord): SheetRow {
  return {
    'Company Name': record.companyName,
    'Root Domain': record.rootDomain,
    Website: record.website,
    Country: record.country,
    Industry: record.industry,
    'Employee Range': record.employeeRange,
    'Business Summary': record.businessSummary,
    'Detected Problems': record.detectedProblems,
    'Best Matching Service': record.bestMatchingService,
    'Primary Contact Angle': record.primaryContactAngle,
    'Opportunity Reason': record.opportunityReason,
    'Lead Score': record.leadScore === null ? '' : String(record.leadScore),
    Priority: record.priority ?? '',
    'Decision Maker': record.decisionMaker,
    Role: record.role,
    'Business Email': record.businessEmail,
    LinkedIn: record.linkedIn,
    Status: record.status,
    'Manual Action': record.manualAction,
    'Email Count': String(record.emailCount),
    'Email Status': record.emailStatus,
    'Gmail Message ID': record.gmailMessageId,
    'Gmail Thread ID': record.gmailThreadId,
    'First Contact Date': record.firstContactDate ?? '',
    'Last Contact Date': record.lastContactDate ?? '',
    'Next Follow-up Date': record.nextFollowUpDate ?? '',
    'First Found': record.firstFound,
    'Last Seen': record.lastSeen,
    'Times Found': String(record.timesFound),
    'Email Subject': record.emailSubject,
    'Email Body': record.emailBody,
    'LinkedIn Message': record.linkedInMessage,
    Tags: serializeTags(record.tags),
    'User Notes': record.userNotes,
    'AI Notes': record.aiNotes,
    'Activity Log': record.activityLog,
  };
}

/**
 * Converts a raw sheet row (as read back from Google Sheets — every
 * value a string, possibly missing) into a `CompanyRecord`. Throws a
 * descriptive `AppError` if a controlled-vocabulary column (Status,
 * Manual Action, Priority, Email Status) holds a value that doesn't
 * match any documented option, rather than silently guessing.
 */
export function fromSheetRow(row: Partial<Record<string, string>>): CompanyRecord {
  const get = (header: LeadsSheetHeader): string => row[header] ?? '';

  const leadScoreRaw = get('Lead Score');
  const priorityRaw = get('Priority');

  return {
    companyName: get('Company Name'),
    rootDomain: get('Root Domain'),
    website: get('Website'),
    country: get('Country'),
    industry: get('Industry'),
    employeeRange: get('Employee Range'),
    businessSummary: get('Business Summary'),
    detectedProblems: get('Detected Problems'),
    bestMatchingService: get('Best Matching Service'),
    primaryContactAngle: get('Primary Contact Angle'),
    opportunityReason: get('Opportunity Reason'),
    leadScore: leadScoreRaw === '' ? null : Number.parseInt(leadScoreRaw, 10),
    priority: priorityRaw === '' ? null : assertOneOf(priorityRaw, PRIORITIES, 'Priority'),
    decisionMaker: get('Decision Maker'),
    role: get('Role'),
    businessEmail: get('Business Email'),
    linkedIn: get('LinkedIn'),
    status: assertOneOf(get('Status') || 'New', STATUSES, 'Status'),
    manualAction: assertOneOf(get('Manual Action') || 'None', MANUAL_ACTIONS, 'Manual Action'),
    emailCount: toIntOrDefault(get('Email Count'), 0),
    emailStatus: assertOneOf(get('Email Status') || 'Pending', EMAIL_STATUSES, 'Email Status'),
    gmailMessageId: get('Gmail Message ID'),
    gmailThreadId: get('Gmail Thread ID'),
    firstContactDate: toIsoDateOrNull(get('First Contact Date')),
    lastContactDate: toIsoDateOrNull(get('Last Contact Date')),
    nextFollowUpDate: toIsoDateOrNull(get('Next Follow-up Date')),
    firstFound: get('First Found'),
    lastSeen: get('Last Seen'),
    timesFound: toIntOrDefault(get('Times Found'), 1),
    emailSubject: get('Email Subject'),
    emailBody: get('Email Body'),
    linkedInMessage: get('LinkedIn Message'),
    tags: parseTags(get('Tags')),
    userNotes: get('User Notes'),
    aiNotes: get('AI Notes'),
    activityLog: get('Activity Log'),
  };
}
