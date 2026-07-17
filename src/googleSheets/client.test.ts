import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadServiceAccountCredentials } from './client';

// These tests cover the local, network-free part of Sheets integration:
// reading and validating the service-account key file. Actually connecting
// to a live spreadsheet is exercised manually (see the Phase 2 report's
// "Testing performed" section) — it isn't something a unit test should hit.
describe('loadServiceAccountCredentials', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sheets-creds-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('reads a valid service-account JSON file', () => {
    const path = join(dir, 'creds.json');
    writeFileSync(path, JSON.stringify({ client_email: 'bot@project.iam.gserviceaccount.com', private_key: 'KEY' }));

    const credentials = loadServiceAccountCredentials(path);

    expect(credentials.client_email).toBe('bot@project.iam.gserviceaccount.com');
    expect(credentials.private_key).toBe('KEY');
  });

  it('throws a clear error when the file does not exist', () => {
    expect(() => loadServiceAccountCredentials(join(dir, 'missing.json'))).toThrow(/Could not read/);
  });

  it('throws a clear error when the file is not valid JSON', () => {
    const path = join(dir, 'creds.json');
    writeFileSync(path, 'not json');

    expect(() => loadServiceAccountCredentials(path)).toThrow(/not valid JSON/);
  });

  it('throws a clear error when required keys are missing', () => {
    const path = join(dir, 'creds.json');
    writeFileSync(path, JSON.stringify({ client_email: 'bot@project.iam.gserviceaccount.com' }));

    expect(() => loadServiceAccountCredentials(path)).toThrow(/missing "client_email" or "private_key"/);
  });
});
