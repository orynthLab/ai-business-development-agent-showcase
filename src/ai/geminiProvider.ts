import { GoogleGenAI } from '@google/genai';
import { AppError } from '../core/errors';
import type { AiProviderClient } from './aiProvider';

/** The minimal surface this provider needs from `GoogleGenAI(...).models` — narrow, so tests can inject a fake instead of hitting the real API. */
interface GenerateContentClient {
  generateContent(params: { model: string; contents: string }): Promise<{ text?: string }>;
}

export type GeminiProviderOptions =
  | { apiKey: string; model: string }
  /** For tests — inject a fake client instead of hitting the real API. */
  | { client: GenerateContentClient; model: string };

export class GeminiProvider implements AiProviderClient {
  private readonly client: GenerateContentClient;
  private readonly model: string;

  constructor(options: GeminiProviderOptions) {
    this.client = 'client' in options ? options.client : new GoogleGenAI({ apiKey: options.apiKey }).models;
    this.model = options.model;
  }

  async generate(prompt: string): Promise<string> {
    const response = await this.client.generateContent({ model: this.model, contents: prompt });
    const text = response.text?.trim();

    if (!text) {
      throw new AppError('Gemini returned no text content.', 'AI_EMPTY_RESPONSE');
    }

    return text;
  }
}
