import { describe, expect, it } from 'vitest';
import type { CompanyRecord } from '../types/company';
import { fromSheetRow, LEADS_SHEET_HEADERS, toSheetRow } from './sheetMapping';

const fullRecord: CompanyRecord = {
  companyName: 'Acme Robotics',
  rootDomain: 'acme.com',
  website: 'https://acme.com',
  country: 'United States',
  industry: 'SaaS',
  employeeRange: '11-50',
  businessSummary: 'Builds warehouse robots for mid-size logistics companies.',
  detectedProblems: 'Manual inventory tracking, no automation.',
  bestMatchingService: 'Workflow Automation',
  primaryContactAngle: 'Workflow Optimization',
  opportunityReason: 'Visible manual processes that automation would streamline.',
  leadScore: 72,
  priority: 'Good Lead',
  decisionMaker: 'Jane Doe',
  role: 'CTO',
  businessEmail: 'jane@acme.com',
  linkedIn: 'https://linkedin.com/in/janedoe',
  status: 'Qualified',
  manualAction: 'None',
  emailCount: 1,
  emailStatus: 'Sent',
  gmailMessageId: '18c1a2b3d4e5f678',
  gmailThreadId: '18c1a2b3d4e5f000',
  firstContactDate: '2026-07-01',
  lastContactDate: '2026-07-01',
  nextFollowUpDate: '2026-07-31',
  firstFound: '2026-06-28',
  lastSeen: '2026-07-01',
  timesFound: 2,
  emailSubject: 'Quick suggestion for Acme Robotics',
  emailBody: 'Hi Jane, ...',
  linkedInMessage: '',
  tags: ['Startup', 'Logistics', 'High Value'],
  userNotes: 'Met founder at a conference last year.',
  aiNotes: 'Website researched 2026-07-01.',
  activityLog: 'Discovered; Website researched; Email sent.',
};

describe('toSheetRow / fromSheetRow', () => {
  it('round-trips a fully populated record without loss', () => {
    const row = toSheetRow(fullRecord);
    expect(fromSheetRow(row)).toEqual(fullRecord);
  });

  it('produces exactly the documented column set', () => {
    const row = toSheetRow(fullRecord);
    expect(Object.keys(row).sort()).toEqual([...LEADS_SHEET_HEADERS].sort());
  });

  it('round-trips a brand-new, mostly-empty record', () => {
    const newRecord: CompanyRecord = {
      ...fullRecord,
      industry: '',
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
      emailCount: 0,
      emailStatus: 'Pending',
      gmailMessageId: '',
      gmailThreadId: '',
      firstContactDate: null,
      lastContactDate: null,
      nextFollowUpDate: null,
      timesFound: 1,
      emailSubject: '',
      emailBody: '',
      tags: [],
      userNotes: '',
      aiNotes: '',
      activityLog: '',
    };

    expect(fromSheetRow(toSheetRow(newRecord))).toEqual(newRecord);
  });

  it('rejects a Status value that is not one of the documented options', () => {
    const row = toSheetRow(fullRecord);
    expect(() => fromSheetRow({ ...row, Status: 'On Hold' })).toThrow(/Status/);
  });

  it('rejects a Manual Action value that is not one of the documented options', () => {
    const row = toSheetRow(fullRecord);
    expect(() => fromSheetRow({ ...row, 'Manual Action': 'Ignore Forever' })).toThrow(/Manual Action/);
  });

  it('rejects an Email Status value that is not one of the controlled set', () => {
    const row = toSheetRow(fullRecord);
    expect(() => fromSheetRow({ ...row, 'Email Status': 'Bounced' })).toThrow(/Email Status/);
  });
});
