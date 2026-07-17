import { describe, expect, it } from 'vitest';
import { AiProviderNotConnectedError, createAiProvider } from './aiProvider';
import { ClaudeProvider } from './claudeProvider';
import { GeminiProvider } from './geminiProvider';

describe('createAiProvider', () => {
  it('returns a real ClaudeProvider when provider is claude and a key is set', () => {
    const provider = createAiProvider({ ai: { provider: 'claude', anthropicApiKey: 'test-key', model: 'claude-sonnet-5', geminiModel: 'gemini-3.5-flash' } });
    expect(provider).toBeInstanceOf(ClaudeProvider);
  });

  it('throws a clear config error when provider is claude but no key is set', () => {
    expect(() => createAiProvider({ ai: { provider: 'claude', model: 'claude-sonnet-5', geminiModel: 'gemini-3.5-flash' } })).toThrow(/ANTHROPIC_API_KEY/);
  });

  it('returns a placeholder for gpt that throws AiProviderNotConnectedError when used', async () => {
    const provider = createAiProvider({ ai: { provider: 'gpt', model: 'claude-sonnet-5', geminiModel: 'gemini-3.5-flash' } });
    await expect(provider.generate('hi')).rejects.toThrow(AiProviderNotConnectedError);
  });

  it('returns a real GeminiProvider when provider is gemini and a key is set', () => {
    const provider = createAiProvider({ ai: { provider: 'gemini', geminiApiKey: 'test-key', model: 'claude-sonnet-5', geminiModel: 'gemini-3.5-flash' } });
    expect(provider).toBeInstanceOf(GeminiProvider);
  });

  it('throws a clear config error when provider is gemini but no key is set', () => {
    expect(() => createAiProvider({ ai: { provider: 'gemini', model: 'claude-sonnet-5', geminiModel: 'gemini-3.5-flash' } })).toThrow(/GEMINI_API_KEY/);
  });
});
