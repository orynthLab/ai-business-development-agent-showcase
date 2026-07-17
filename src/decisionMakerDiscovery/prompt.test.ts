import { describe, expect, it } from 'vitest';
import {
  buildDecisionMakerPrompt,
  computeConfidence,
  parseDecisionMakerMentions,
  selectByRolePriority,
} from './prompt';

const ROLE_PRIORITY = ['Founder', 'Co-Founder', 'CEO', 'Owner', 'Managing Director', 'Director', 'CTO', 'COO', 'Head of Operations', 'General Contact'];

describe('buildDecisionMakerPrompt', () => {
  it('includes only non-empty pages, labeled, and lists them as valid foundOn values', () => {
    const prompt = buildDecisionMakerPrompt({ Home: 'We build robots.', Team: '', Contact: 'Call us at 555-0100.' });
    expect(prompt).toContain('--- Home page ---\nWe build robots.');
    expect(prompt).toContain('--- Contact page ---\nCall us at 555-0100.');
    expect(prompt).not.toContain('--- Team page ---');
    expect(prompt).toContain('one of: Home, Contact');
  });

  it('instructs the model never to invent a name and never to guess/construct an email', () => {
    const prompt = buildDecisionMakerPrompt({ Home: 'x' });
    expect(prompt).toMatch(/[Nn]ever invent, guess, or infer/);
    expect(prompt).toMatch(/[Nn]ever construct or guess an email address/);
  });

  it('asks for every named individual, not just one', () => {
    const prompt = buildDecisionMakerPrompt({ Home: 'x' });
    expect(prompt).toMatch(/every distinct named individual/);
  });
});

describe('parseDecisionMakerMentions', () => {
  it('parses a response with multiple named individuals', () => {
    const valid = JSON.stringify({
      people: [
        { name: 'Jane Smith', role: 'CEO', businessEmail: 'jane@acme.com', foundOn: 'Team' },
        { name: 'Bob Jones', role: 'Sales Manager', businessEmail: '', foundOn: 'Contact' },
      ],
    });

    expect(parseDecisionMakerMentions(valid)).toEqual([
      { name: 'Jane Smith', role: 'CEO', businessEmail: 'jane@acme.com', foundOn: 'Team' },
      { name: 'Bob Jones', role: 'Sales Manager', businessEmail: '', foundOn: 'Contact' },
    ]);
  });

  it('treats an empty people array as a valid "nobody found" result, not an error', () => {
    expect(parseDecisionMakerMentions(JSON.stringify({ people: [] }))).toEqual([]);
  });

  it('rejects a businessEmail that does not look like a real email address', () => {
    const bad = JSON.stringify({ people: [{ name: 'Jane', role: 'CEO', businessEmail: 'contact via the form', foundOn: 'Team' }] });
    expect(parseDecisionMakerMentions(bad)).toBeNull();
  });

  it('rejects invalid JSON', () => {
    expect(parseDecisionMakerMentions('not json')).toBeNull();
  });

  it('rejects a response missing the people array', () => {
    expect(parseDecisionMakerMentions(JSON.stringify({}))).toBeNull();
  });
});

describe('selectByRolePriority', () => {
  it('picks the highest-ranked matching role, even if it appears later in the list', () => {
    const mentions = [
      { name: 'Bob Jones', role: 'Sales Manager', businessEmail: '', foundOn: 'Contact' },
      { name: 'Jane Smith', role: 'Founder & CEO', businessEmail: '', foundOn: 'Team' },
    ];
    const result = selectByRolePriority(mentions, ROLE_PRIORITY);
    expect(result?.mention.name).toBe('Jane Smith'); // "Founder" outranks "Sales Manager" (unranked)
    expect(result?.matchedRole).toBe(true);
  });

  it('prefers Founder over CEO when both are present', () => {
    const mentions = [
      { name: 'Jane Smith', role: 'CEO', businessEmail: '', foundOn: 'Team' },
      { name: 'Sam Lee', role: 'Founder', businessEmail: '', foundOn: 'Team' },
    ];
    const result = selectByRolePriority(mentions, ROLE_PRIORITY);
    expect(result?.mention.name).toBe('Sam Lee');
  });

  it('falls back to the first mention when no role matches the priority list', () => {
    const mentions = [{ name: 'Bob Jones', role: 'Sales Manager', businessEmail: '', foundOn: 'Contact' }];
    const result = selectByRolePriority(mentions, ROLE_PRIORITY);
    expect(result).toEqual({ mention: mentions[0], matchedRole: false });
  });

  it('returns null for an empty mentions list', () => {
    expect(selectByRolePriority([], ROLE_PRIORITY)).toBeNull();
  });
});

describe('computeConfidence', () => {
  it('is High when the role matched priority and an email was found', () => {
    expect(computeConfidence({ name: 'x', role: 'CEO', businessEmail: 'x@acme.com', foundOn: 'Team' }, true)).toBe('High');
  });

  it('is Medium when the role matched priority but no email was found', () => {
    expect(computeConfidence({ name: 'x', role: 'CEO', businessEmail: '', foundOn: 'Team' }, true)).toBe('Medium');
  });

  it('is Low when the role did not match the priority list, regardless of email', () => {
    expect(computeConfidence({ name: 'x', role: 'Sales Manager', businessEmail: 'x@acme.com', foundOn: 'Team' }, false)).toBe('Low');
  });
});
