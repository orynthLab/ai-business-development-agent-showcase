import { describe, expect, it, vi } from 'vitest';
import { ClaudeProvider } from './claudeProvider';

function fakeClient(text: string) {
  return { messages: { create: vi.fn().mockResolvedValue({ content: [{ type: 'text', text }] }) } };
}

describe('ClaudeProvider', () => {
  it('returns the concatenated text content from the response', async () => {
    const client = fakeClient('Hello from Claude.');
    const provider = new ClaudeProvider({ client, model: 'claude-sonnet-5' });

    const result = await provider.generate('Say hello.');

    expect(result).toBe('Hello from Claude.');
    expect(client.messages.create).toHaveBeenCalledWith(
      expect.objectContaining({ messages: [{ role: 'user', content: 'Say hello.' }] }),
    );
  });

  it('ignores non-text content blocks', async () => {
    const client = {
      messages: {
        create: vi.fn().mockResolvedValue({
          content: [
            { type: 'tool_use', id: 'x', name: 'y', input: {} },
            { type: 'text', text: 'The actual answer.' },
          ],
        }),
      },
    };
    const provider = new ClaudeProvider({ client, model: 'claude-sonnet-5' });

    expect(await provider.generate('Anything.')).toBe('The actual answer.');
  });

  it('throws a clear error when the response has no text content', async () => {
    const client = { messages: { create: vi.fn().mockResolvedValue({ content: [] }) } };
    const provider = new ClaudeProvider({ client, model: 'claude-sonnet-5' });

    await expect(provider.generate('Anything.')).rejects.toThrow(/no text content/);
  });

  it('uses a custom model when provided', async () => {
    const client = fakeClient('ok');
    const provider = new ClaudeProvider({ client, model: 'claude-haiku-4-5-20251001' });

    await provider.generate('hi');

    expect(client.messages.create).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-haiku-4-5-20251001' }),
    );
  });
});
