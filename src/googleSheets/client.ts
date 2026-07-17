// Google Sheets authentication and connection. This is the one place
// that talks to the real Google Sheets API — everything else in
// src/googleSheets/ works against the CompanyRecord/LeadsWorksheet
// abstractions and doesn't know google-spreadsheet exists.

import { readFileSync } from 'node:fs';
import { JWT } from 'google-auth-library';
import { GoogleSpreadsheet, type GoogleSpreadsheetWorksheet } from 'google-spreadsheet';
import type { AppConfig } from '../config/schema';
import { AppError } from '../core/errors';
import { LEADS_SHEET_HEADERS, LEADS_SHEET_TITLE } from './sheetMapping';

export class SheetSchemaError extends AppError {
  constructor(message: string) {
    super(message, 'SHEET_SCHEMA_ERROR');
    this.name = 'SheetSchemaError';
  }
}

interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
}

/** Reads and validates the service-account JSON key file at the configured path. */
export function loadServiceAccountCredentials(path: string): ServiceAccountCredentials {
  let raw: string;
  try {
    raw = readFileSync(path, 'utf-8');
  } catch (error) {
    throw new AppError(
      `Could not read Google service account credentials at "${path}": ${(error as Error).message}. ` +
      'Check GOOGLE_SHEETS_CREDENTIALS_PATH in your .env file.',
      'CREDENTIALS_READ_ERROR',
    );
  }

  let parsed: Partial<ServiceAccountCredentials>;
  try {
    parsed = JSON.parse(raw) as Partial<ServiceAccountCredentials>;
  } catch (error) {
    throw new AppError(
      `Google service account credentials at "${path}" are not valid JSON: ${(error as Error).message}`,
      'CREDENTIALS_INVALID',
    );
  }

  if (!parsed.client_email || !parsed.private_key) {
    throw new AppError(
      `Google service account credentials at "${path}" are missing "client_email" or "private_key".`,
      'CREDENTIALS_INVALID',
    );
  }

  return { client_email: parsed.client_email, private_key: parsed.private_key };
}

/** Builds an authenticated JWT client for the Sheets API from the configured service account. */
export function createGoogleSheetsAuth(config: Pick<AppConfig, 'googleSheets'>): JWT {
  const credentials = loadServiceAccountCredentials(config.googleSheets.credentialsPath);
  return new JWT({
    email: credentials.client_email,
    key: credentials.private_key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

/**
 * Connects to the configured spreadsheet and returns the "Leads"
 * worksheet, creating it with the documented headers if it doesn't
 * exist yet, or failing clearly if an existing sheet is missing
 * required columns (docs/08-google-sheet-crm.md).
 */
export async function connectToLeadsWorksheet(
  config: Pick<AppConfig, 'googleSheets'>,
): Promise<GoogleSpreadsheetWorksheet> {
  const auth = createGoogleSheetsAuth(config);
  const doc = new GoogleSpreadsheet(config.googleSheets.sheetId, auth);
  await doc.loadInfo();

  const existingSheet = doc.sheetsByTitle[LEADS_SHEET_TITLE];
  if (!existingSheet) {
    // A new Google Sheet's default grid is only 26 columns (A-Z) — explicitly
    // request enough columns for the full header row, or addSheet fails with
    // "Sheet is not large enough to fit N columns" once the header count
    // exceeds that default.
    return doc.addSheet({
      title: LEADS_SHEET_TITLE,
      headerValues: [...LEADS_SHEET_HEADERS],
      gridProperties: { columnCount: LEADS_SHEET_HEADERS.length },
    });
  }

  await existingSheet.loadHeaderRow();
  const missing = LEADS_SHEET_HEADERS.filter((header) => !existingSheet.headerValues.includes(header));
  if (missing.length > 0) {
    throw new SheetSchemaError(
      `The "${LEADS_SHEET_TITLE}" sheet is missing required column(s): ${missing.join(', ')}. ` +
      'Update the sheet to match docs/08-google-sheet-crm.md before running the app.',
    );
  }

  return existingSheet;
}
