// The single reusable service every module uses to read from and write
// to the Leads sheet (docs/08-google-sheet-crm.md, "Google Sheets Upsert
// Service"). No other module talks to google-spreadsheet directly.

import { toIsoDate } from '../core/date';
import { AppError } from '../core/errors';
import { logger } from '../core/logger';
import type {
  CompanyRecord,
  CompanyStatus,
  EmailStatus,
  IsoDateString,
  LeadPriority,
} from '../types/company';
import { appendAiNote } from './aiNotes';
import { createNewCompanyRecord, type NewCompanyCandidate } from './newCompanyRecord';
import { normalizeRootDomain } from './rootDomain';
import { fromSheetRow, toSheetRow } from './sheetMapping';
import { mergeTags } from './tags';

/**
 * A structural subset of `GoogleSpreadsheetRow` — enough for the Upsert
 * Service to do its job, and small enough to implement with an in-memory
 * fake in tests instead of hitting the real Sheets API.
 */
export interface LeadsWorksheetRow {
  toObject(): Partial<Record<string, string>>;
  assign(values: Record<string, string>): void;
  save(): Promise<void>;
}

/** A structural subset of `GoogleSpreadsheetWorksheet` — see `LeadsWorksheetRow`. */
export interface LeadsWorksheet {
  getRows(): Promise<LeadsWorksheetRow[]>;
  addRow(values: Record<string, string>): Promise<LeadsWorksheetRow>;
}

/**
 * Fields an automated module is allowed to write. Deliberately excludes
 * `manualAction` and `userNotes` — those are user-owned columns
 * (docs/08-google-sheet-crm.md) and the write path has no way to set
 * them at all, not just a runtime check that discards them.
 *
 * `tags` is merged in, never replacing existing tags. `aiNotes` is
 * appended as a new timestamped history entry, never replacing prior
 * entries (`src/googleSheets/aiNotes.ts`). Every other field here
 * overwrites the previous value on an existing row — these are all
 * outreach-lifecycle fields that only the module that owns that stage
 * (Business Analysis, Email Generation, Follow-up Engine, ...) should be
 * passing in the first place; a plain re-discovery `upsert()` call
 * passes none of them.
 */
export interface UpsertFields {
  businessSummary?: string;
  detectedProblems?: string;
  bestMatchingService?: string;
  primaryContactAngle?: string;
  opportunityReason?: string;
  leadScore?: number | null;
  priority?: LeadPriority | null;
  decisionMaker?: string;
  role?: string;
  businessEmail?: string;
  linkedIn?: string;
  status?: CompanyStatus;
  emailCount?: number;
  emailStatus?: EmailStatus;
  gmailMessageId?: string;
  gmailThreadId?: string;
  firstContactDate?: IsoDateString | null;
  lastContactDate?: IsoDateString | null;
  nextFollowUpDate?: IsoDateString | null;
  emailSubject?: string;
  emailBody?: string;
  linkedInMessage?: string;
  /** Tags to add — merged case-insensitively; never removes an existing tag. */
  tags?: string[];
  /** A new AI Notes history entry to append (timestamped automatically) — never replaces prior entries. */
  aiNotes?: string;
  activityLog?: string;
}

export interface UpsertResult {
  record: CompanyRecord;
  /** `true` if this call inserted a brand-new row, `false` if it updated an existing one. */
  created: boolean;
}

export class GoogleSheetsUpsertService {
  constructor(private readonly worksheet: LeadsWorksheet) {}

  /**
   * Looks up a company by root domain (normalizing the input first), so
   * callers can pass either a bare domain or a full URL. Returns `null`
   * if no row exists yet — not found is a normal outcome, not an error.
   */
  async findByRootDomain(domainOrUrl: string): Promise<{ row: LeadsWorksheetRow; record: CompanyRecord } | null> {
    const target = normalizeRootDomain(domainOrUrl);
    const rows = await this.worksheet.getRows();

    for (const row of rows) {
      const record = fromSheetRow(row.toObject());
      if (record.rootDomain === target) {
        return { row, record };
      }
    }

    return null;
  }

  /**
   * Inserts a new company or updates an existing one, keyed by
   * normalized root domain (docs/08-google-sheet-crm.md, docs/03-search-engine-company-discovery.md).
   *
   * - New company: creates a row via `createNewCompanyRecord`, then applies `fields`.
   * - Existing company: refreshes the profile fields carried on `candidate`
   *   (Company Name, Website, Country, Industry, Employee Range) if a
   *   later discovery run reports different values, updates `Last Seen`
   *   and increments `Times Found`, then applies `fields` — all without
   *   ever touching `Manual Action`, `User Notes`, or any outreach-history
   *   field that isn't explicitly passed in.
   */
  async upsert(candidate: NewCompanyCandidate, fields: UpsertFields = {}, now: Date = new Date()): Promise<UpsertResult> {
    const rootDomain = normalizeRootDomain(candidate.website);
    const existing = await this.findByRootDomain(rootDomain);

    if (!existing) {
      const created = createNewCompanyRecord({ ...candidate, rootDomain }, now);
      const record = this.applyFields(created, fields, now);
      await this.worksheet.addRow(toSheetRow(record));
      logger.info('Google Sheet Updated', { rootDomain, action: 'insert' });
      return { record, created: true };
    }

    const refreshedProfile: CompanyRecord = {
      ...existing.record,
      companyName: candidate.companyName,
      website: candidate.website,
      country: candidate.country,
      industry: candidate.industry ?? existing.record.industry,
      employeeRange: candidate.employeeRange ?? existing.record.employeeRange,
      lastSeen: toIsoDate(now),
      timesFound: existing.record.timesFound + 1,
    };
    const record = this.applyFields(refreshedProfile, fields, now);
    existing.row.assign(toSheetRow(record));
    await existing.row.save();
    logger.info('Google Sheet Updated', { rootDomain, action: 'update' });
    return { record, created: false };
  }

  /**
   * Lists every company currently in the given `Status` — e.g. `'New'`
   * for Website Research to pick up what Search Engine discovered. Read
   * order matches sheet row order; callers that need a stable processing
   * order should not assume anything further.
   */
  async listByStatus(status: CompanyStatus): Promise<CompanyRecord[]> {
    const rows = await this.worksheet.getRows();
    return rows.map((row) => fromSheetRow(row.toObject())).filter((record) => record.status === status);
  }

  /** Lists every company in the CRM, regardless of status — one Sheets read, used for dashboards/reporting rather than per-stage processing. */
  async listAll(): Promise<CompanyRecord[]> {
    const rows = await this.worksheet.getRows();
    return rows.map((row) => fromSheetRow(row.toObject()));
  }

  /**
   * Updates an already-known company by root domain, without requiring a
   * full `NewCompanyCandidate` — the natural shape for modules (Website
   * Research, Business Analysis, Email Generation, Follow-up Engine)
   * that only ever update existing rows and never insert. Throws if no
   * row exists for the given root domain; use `upsert` when the company
   * might not exist yet.
   */
  async updateFields(domainOrUrl: string, fields: UpsertFields, now: Date = new Date()): Promise<CompanyRecord> {
    const existing = await this.findByRootDomain(domainOrUrl);
    if (!existing) {
      throw new AppError(
        `No CRM row found for root domain derived from "${domainOrUrl}". Use upsert() if the company might not exist yet.`,
        'COMPANY_NOT_FOUND',
      );
    }

    const record = this.applyFields(existing.record, fields, now);
    existing.row.assign(toSheetRow(record));
    await existing.row.save();
    logger.info('Google Sheet Updated', { rootDomain: existing.record.rootDomain, action: 'update' });
    return record;
  }

  /**
   * Applies `fields` onto `base`, handling the two fields with special
   * merge semantics (`tags` merges, `aiNotes` appends) so `upsert`'s
   * insert and update paths share exactly one code path for this logic.
   */
  private applyFields(base: CompanyRecord, fields: UpsertFields, now: Date): CompanyRecord {
    const { tags: incomingTags, aiNotes: aiNoteToAppend, ...rest } = fields;
    return {
      ...base,
      ...rest,
      tags: mergeTags(base.tags, incomingTags ?? []),
      aiNotes: aiNoteToAppend === undefined ? base.aiNotes : appendAiNote(base.aiNotes, aiNoteToAppend, now),
    };
  }
}
