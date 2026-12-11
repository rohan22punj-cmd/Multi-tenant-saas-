/**
 * Creates and exports a Redis client (ioredis).
 * Reconnect strategy with capped delay, error logging, and status reporting.
 */

import Redis from 'ioredis';
import env from './env.js';

let redis = null;

export const connectRedis = () => {
  redis = new Redis(env.redisUrl, {
    maxRetriesPerRequest: 3,
    lazyConnect: true,
    retryStrategy(times) {
      const delay = Math.min(times * 50, 2000);
      return delay;
    },
  });

  redis.on('connect', () => console.log('Redis connected'));
  redis.on('ready', () => console.log('Redis ready'));
  redis.on('error', (err) => console.error('Redis error:', err.message));
  redis.on('close', () => console.log('Redis connection closed'));

  return redis.connect().then(() => redis).catch((err) => {
    console.error('Failed to connect to Redis initially:', err.message);
    return redis; // non-fatal for startup
  });
};

export const getRedis = () => redis;

export default redis;
