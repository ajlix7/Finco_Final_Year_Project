import { config } from './config/index.js';
import { createApp } from './app.js';
import { createApiServer } from './https.js';
import { logger } from './shared/logger.js';
import { pool } from './shared/db/pool.js';

const server = createApiServer(createApp(), config);
server.listen(config.PORT, () => {
  logger.info({ transport: config.API_TRANSPORT }, `FincoERP API listening on port ${config.PORT}`);
});

// Stop cleanly: finish open requests, then close database connections.
function shutdown(signal) {
  logger.info(`${signal} received, shutting down`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
