import { describe, expect, it } from 'vitest';
import { appendAiNote } from './aiNotes';

describe('appendAiNote', () => {
  it('starts a fresh history with a single timestamped entry', () => {
    const now = new Date('2026-07-12T09:00:00.000Z');
    expect(appendAiNote('', 'Website researched.', now)).toBe('[2026-07-12T09:00:00.000Z] Website researched.');
  });

  it('appends to existing history on a new line, never dropping prior entries', () => {
    const first = appendAiNote('', 'Website researched.', new Date('2026-07-12T09:00:00.000Z'));
    const second = appendAiNote(first, 'Email generated.', new Date('2026-07-12T09:05:00.000Z'));

    expect(second).toBe(
      '[2026-07-12T09:00:00.000Z] Website researched.\n[2026-07-12T09:05:00.000Z] Email generated.',
    );
  });
});
