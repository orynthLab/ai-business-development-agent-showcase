// Implements the rule repeated across every business document: one
// company's failure must never stop the workflow. Log it, skip it,
// continue with the rest. Every future module that loops over companies
// should use runForEachCompany rather than a bare for-loop, so this
// guarantee holds everywhere automatically.

import { logger } from './logger';

export interface SafeResult<T> {
  ok: boolean;
  value?: T;
  error?: Error;
}

export async function runSafely<T>(label: string, fn: () => Promise<T> | T): Promise<SafeResult<T>> {
  try {
    const value = await fn();
    return { ok: true, value };
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    logger.error('Error', { label, message: err.message });
    return { ok: false, error: err };
  }
}

export async function runForEachCompany<TItem, TResult>(
  items: TItem[],
  labelFor: (item: TItem) => string,
  fn: (item: TItem) => Promise<TResult> | TResult,
): Promise<Array<SafeResult<TResult>>> {
  const results: Array<SafeResult<TResult>> = [];
  for (const item of items) {
    results.push(await runSafely(labelFor(item), () => fn(item)));
  }
  return results;
}
