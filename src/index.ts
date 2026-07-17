import { loadConfig } from './config';
import { ConfigError } from './core/errors';
import { logger } from './core/logger';
import { createServer } from './server';

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);

function main() {
  const config = loadConfig();
  const server = createServer(config);

  server.listen(PORT, () => {
    logger.info('Server Started', { port: PORT, aiProvider: config.ai.provider });
  });
}

try {
  main();
} catch (error) {
  if (error instanceof ConfigError) {
    // Per docs/10: if a required credential/config value is missing, stop
    // and clearly tell the user what needs configuring — not a stack trace.
    console.error(`Configuration error: ${error.message}`);
    process.exit(1);
  }
  throw error;
}
