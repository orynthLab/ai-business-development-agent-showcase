import { describe, expect, it, vi } from 'vitest';
import { GeminiProvider } from './geminiProvider';

function fakeClient(text: string | undefined) {
  return { generateContent: vi.fn().mockResolvedValue({ text }) };
}

describe('GeminiProvider', () => {
  it('returns the response text', async () => {
    const client = fakeClient('Hello from Gemini.');
    const provider = new GeminiProvider({ client, model: 'gemini-3.5-flash' });

    const result = await provider.generate('Say hello.');

    expect(result).toBe('Hello from Gemini.');
    expect(client.generateContent).toHaveBeenCalledWith({ model: 'gemini-3.5-flash', contents: 'Say hello.' });
  });

  it('trims surrounding whitespace from the response text', async () => {
    const client = fakeClient('  padded response  \n');
    const provider = new GeminiProvider({ client, model: 'gemini-3.5-flash' });

    expect(await provider.generate('Anything.')).toBe('padded response');
  });

  it('throws a clear error when the response has no text content', async () => {
    const client = fakeClient(undefined);
    const provider = new GeminiProvider({ client, model: 'gemini-3.5-flash' });

    await expect(provider.generate('Anything.')).rejects.toThrow(/no text content/);
  });

  it('throws a clear error when the response text is empty/whitespace-only', async () => {
    const client = fakeClient('   ');
    const provider = new GeminiProvider({ client, model: 'gemini-3.5-flash' });

    await expect(provider.generate('Anything.')).rejects.toThrow(/no text content/);
  });

  it('uses a custom model when provided', async () => {
    const client = fakeClient('ok');
    const provider = new GeminiProvider({ client, model: 'gemini-2.5-flash' });

    await provider.generate('hi');

    expect(client.generateContent).toHaveBeenCalledWith(expect.objectContaining({ model: 'gemini-2.5-flash' }));
  });
});
