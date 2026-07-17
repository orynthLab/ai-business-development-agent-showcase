import Anthropic from '@anthropic-ai/sdk';
import { AppError } from '../core/errors';
import type { AiProviderClient } from './aiProvider';

const DEFAULT_MAX_TOKENS = 1024;

interface MessagesClient {
  messages: Pick<Anthropic['messages'], 'create'>;
}

export type ClaudeProviderOptions =
  | { apiKey: string; model: string }
  /** For tests — inject a fake client instead of hitting the real API. */
  | { client: MessagesClient; model: string };

export class ClaudeProvider implements AiProviderClient {
  private readonly client: MessagesClient;
  private readonly model: string;

  constructor(options: ClaudeProviderOptions) {
    this.client = 'client' in options ? options.client : new Anthropic({ apiKey: options.apiKey });
    this.model = options.model;
  }

  async generate(prompt: string): Promise<string> {
    const message = await this.client.messages.create({
      model: this.model,
      max_tokens: DEFAULT_MAX_TOKENS,
      messages: [{ role: 'user', content: prompt }],
    });

    const text = message.content
      .filter((block): block is Anthropic.TextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    if (!text) {
      throw new AppError('Claude returned no text content.', 'AI_EMPTY_RESPONSE');
    }

    return text;
  }
}
