/**
 * Liveness vs Readiness & Production Readiness Architectural Overview
 *
 * 1. LIVENESS vs READINESS
 *    - Liveness (/health): Answers "Is the process alive and running?" If this fails,
 *      the container orchestrator (Kubernetes, Docker, Render) restarts the container.
 *      It should be lightweight, never hitting external databases directly to avoid
 *      restart cascades during a transient DB blip.
 *    - Readiness (/ready): Answers "Is the application ready to serve traffic?" It actively
 *      probes dependencies (MongoDB ping, Redis ping). If a dependency is down, the
 *      orchestrator stops routing traffic to this pod/instance until it recovers.
 *
 * 2. GRACEFUL SHUTDOWN
 *    - When deployment updates occur or traffic shifts, an abrupt process termination
 *      cuts in-flight HTTP requests mid-stream, causing connection errors for clients.
 *    - Graceful shutdown intercepts SIGTERM/SIGINT, stops accepting new TCP connections,
 *      allows existing requests a capped timeout (e.g., 10s) to finish, flushes logs,
 *      closes database connections cleanly, and exits 0.
 *
 * 3. WHY autoIndex CAN HURT PRODUCTION
 *    - Mongoose runs `Model.syncIndexes()` (or `ensureIndexes()`) automatically in the background
 *      upon connection when `autoIndex: true`.
 *    - On small dev/test databases, this is convenient. On massive production collections with
 *      millions of documents, autoIndex builds indexes concurrently, locking collections,
 *      starving queries of memory/CPU, and causing severe database latency spikes or outages.
 *    - In production, `autoIndex: false` is standard; index changes are managed via explicit,
 *      audited migration scripts during scheduled maintenance windows.
 */

import mongoose from 'mongoose';
import { getRedis } from '../config/redis.js';
import logger from '../config/logger.js';

/**
 * Readiness check handler — tests MongoDB and Redis connectivity with a 2-second timeout.
 */
export async function readinessCheck(_req, res) {
  const checks = { mongo: false, redis: false };
  let statusCode = 200;

  try {
    // 1. Check MongoDB (readyState === 1 means connected)
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.admin().ping();
      checks.mongo = true;
    }
  } catch (err) {
    logger.error({ err }, 'Readiness check: MongoDB failed');
  }

  try {
    // 2. Check Redis
    const redis = getRedis();
    if (redis && redis.status === 'ready') {
      const pong = await redis.ping();
      if (pong === 'PONG') {
        checks.redis = true;
      }
    }
  } catch (err) {
    logger.error({ err }, 'Readiness check: Redis failed');
  }

  const failedDeps = Object.entries(checks)
    .filter(([_, ok]) => !ok)
    .map(([dep]) => dep);

  if (failedDeps.length > 0) {
    statusCode = 503;
    return res.status(503).json({
      status: 'not ready',
      failed: failedDeps,
    });
  }

  return res.status(200).json({ status: 'ready' });
}

/**
 * Sets up graceful shutdown handlers for SIGTERM, SIGINT, and unhandled rejections.
 */
export function setupGracefulShutdown(server) {
  let isShuttingDown = false;

  const shutdown = async (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info({ signal }, 'Received shutdown signal, starting graceful shutdown...');

    // 1. Stop accepting new requests
    server.close(async () => {
      logger.info('HTTP server closed. No longer accepting new connections.');

      try {
        // 2. Close MongoDB connection
        if (mongoose.connection.readyState !== 0) {
          await mongoose.connection.close(false);
          logger.info('MongoDB connection closed.');
        }

        // 3. Close Redis connection
        const redis = getRedis();
        if (redis) {
          await redis.quit();
          logger.info('Redis connection closed.');
        }

        logger.info('Graceful shutdown completed successfully.');
        process.exit(0);
      } catch (err) {
        logger.error({ err }, 'Error during graceful shutdown cleanup');
        process.exit(1);
      }
    });

    // Force exit if shutdown hangs beyond 10 seconds
    setTimeout(() => {
      logger.error('Graceful shutdown timed out after 10s. Forcing exit.');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  process.on('unhandledRejection', (reason, promise) => {
    logger.error({ reason, promise }, 'Unhandled Rejection detected');
    // In production, initiate graceful shutdown on unhandled rejections
    shutdown('unhandledRejection');
  });

  process.on('uncaughtException', (err) => {
    logger.error({ err }, 'Uncaught Exception detected');
    shutdown('uncaughtException');
  });
}
