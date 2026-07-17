// The AI Provider Interface (docs/02-technical-architecture.md): every
// module that needs an LLM call goes through this one interface, never
// a provider SDK directly, so switching AI_PROVIDER is a configuration
// change only.

import { AppError } from '../core/errors';
import type { AppConfig } from '../config/schema';
import { ClaudeProvider } from './claudeProvider';
import { GeminiProvider } from './geminiProvider';

export interface AiProviderClient {
  /** Sends a single prompt, returns the model's text response. */
  generate(prompt: string): Promise<string>;
}

export class AiProviderNotConnectedError extends AppError {
  constructor(provider: string, integrationNote: string) {
    super(`AI provider "${provider}" is not connected yet: ${integrationNote}`, 'AI_PROVIDER_NOT_CONNECTED');
    this.name = 'AiProviderNotConnectedError';
  }
}

class NotConnectedProvider implements AiProviderClient {
  constructor(
    private readonly providerName: string,
    private readonly integrationNote: string,
  ) {}

  async generate(): Promise<string> {
    throw new AiProviderNotConnectedError(this.providerName, this.integrationNote);
  }
}

/**
 * Builds the active AI provider client from configuration. Claude (the
 * documented default — docs/02-technical-architecture.md, "Primary =
 * Claude") and Gemini are both connected to a real SDK. GPT is wired
 * into this same factory/interface so switching to it later is a
 * configuration change only, but it currently throws
 * `AiProviderNotConnectedError` until its own SDK integration is added —
 * the same honest, flagged-placeholder pattern used for the Phase 3
 * search sources, for the same reason: don't ship an unverified
 * integration silently.
 */
export function createAiProvider(config: Pick<AppConfig, 'ai'>): AiProviderClient {
  switch (config.ai.provider) {
    case 'claude': {
      if (!config.ai.anthropicApiKey) {
        throw new AppError('AI_PROVIDER is "claude" but ANTHROPIC_API_KEY is not set.', 'AI_PROVIDER_MISCONFIGURED');
      }
      return new ClaudeProvider({ apiKey: config.ai.anthropicApiKey, model: config.ai.model });
    }
    case 'gpt':
      return new NotConnectedProvider('gpt', 'requires an OpenAI SDK integration, not yet implemented.');
    case 'gemini': {
      if (!config.ai.geminiApiKey) {
        throw new AppError('AI_PROVIDER is "gemini" but GEMINI_API_KEY is not set.', 'AI_PROVIDER_MISCONFIGURED');
      }
      return new GeminiProvider({ apiKey: config.ai.geminiApiKey, model: config.ai.geminiModel });
    }
    default:
      throw new AppError(`Unknown AI provider "${config.ai.provider}".`, 'AI_PROVIDER_MISCONFIGURED');
  }
}
