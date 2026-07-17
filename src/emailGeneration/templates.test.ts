import { describe, expect, it } from 'vitest';
import { selectTemplate } from './templates';

describe('selectTemplate', () => {
  it('matches the website/mobile template for Website Development', () => {
    expect(selectTemplate('Website Development', '').id).toBe('website-and-mobile');
  });

  it('matches the automation template for AI Automation', () => {
    expect(selectTemplate('AI Automation', '').id).toBe('automation');
  });

  it('matches the partnership template for White-label Development Partnership', () => {
    expect(selectTemplate('White-label Development Partnership', '').id).toBe('partnership');
  });

  it('falls back to the primary contact angle when the service itself has no keyword match', () => {
    expect(selectTemplate('Consulting Retainer', 'Workflow Optimization').id).toBe('automation');
  });

  it('falls back to the general template when nothing matches', () => {
    expect(selectTemplate('Something Unrelated', 'Also Unrelated').id).toBe('general');
  });

  it('is deterministic — the same input always selects the same template', () => {
    const first = selectTemplate('AI Automation', '');
    const second = selectTemplate('AI Automation', '');
    expect(first.id).toBe(second.id);
  });
});
