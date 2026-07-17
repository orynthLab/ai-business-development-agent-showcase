import { describe, expect, it, vi } from 'vitest';
import { logger } from './logger';

describe('logger', () => {
  it('writes structured JSON to console.log with level, event, timestamp, and extra fields', () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    logger.info('Workflow Started', { runId: 'abc-123' });

    expect(spy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(spy.mock.calls[0][0] as string);
    expect(logged.level).toBe('info');
    expect(logged.event).toBe('Workflow Started');
    expect(logged.runId).toBe('abc-123');
    expect(typeof logged.timestamp).toBe('string');

    spy.mockRestore();
  });

  it('writes errors to console.error, not console.log', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    logger.error('Error', { message: 'website unreachable' });

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(logSpy).not.toHaveBeenCalled();

    errorSpy.mockRestore();
    logSpy.mockRestore();
  });
});
