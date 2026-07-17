/**
 * Strips a markdown code fence (```` ```json ... ``` ```` or ```` ``` ... ``` ````)
 * around a JSON payload, if present — models frequently wrap JSON in one
 * even when told not to. Shared by every module that parses a JSON
 * response from an AI provider.
 */
export function extractJson(text: string): string {
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return fenceMatch ? fenceMatch[1] : trimmed;
}
