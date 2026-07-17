// Test-only helpers. An in-memory stand-in for a real Google Sheets
// worksheet, structurally compatible with `LeadsWorksheet`. Lets anything
// that depends on the Upsert Service be tested fully offline — no
// network, no real spreadsheet required. Shared across test files rather
// than reimplemented per file.

import type { LeadsWorksheet, LeadsWorksheetRow } from './upsertService';

export class FakeRow implements LeadsWorksheetRow {
  constructor(public data: Record<string, string>) {}
  toObject() {
    return { ...this.data };
  }
  assign(values: Record<string, string>) {
    this.data = { ...this.data, ...values };
  }
  async save() {
    // no-op: FakeWorksheet reads directly from this row's `data`.
  }
}

export class FakeWorksheet implements LeadsWorksheet {
  rows: FakeRow[] = [];
  async getRows() {
    return this.rows;
  }
  async addRow(values: Record<string, string>) {
    const row = new FakeRow(values);
    this.rows.push(row);
    return row;
  }
}
