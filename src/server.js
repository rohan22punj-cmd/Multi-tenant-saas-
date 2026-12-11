/**
 * Entry point — connects to databases and starts listening.
 **/

import app from './app.js';
import env from './config/env.js';
import connectDB from './config/db.js';
import { connectRedis } from './config/redis.js';
import { initRevocation } from './services/revocation.service.js';
import { setupGracefulShutdown } from './utils/shutdown.js';

const start = async () => {
  try {
    await connectDB();
    await connectRedis();
    await initRevocation(); // Initialize revocation list (Redis-backed)

    const server = app.listen(env.port, () => {
      console.log(`Server running on port ${env.port} [${env.nodeEnv}]`);
    });

    setupGracefulShutdown(server);
  } catch (err) {
    console.error('Failed to start:', err);
    process.exit(1);
  }
};

start();
