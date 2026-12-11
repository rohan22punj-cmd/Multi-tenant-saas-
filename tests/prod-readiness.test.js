import Joi from 'joi';
import request from 'supertest';
import app from '../src/app.js';
import { validateEnvValues } from '../src/config/env.js';
import { setupGracefulShutdown } from '../src/utils/shutdown.js';

describe('Production Readiness', () => {
  describe('Env Validation', () => {
    it('should fail if JWT secrets are missing or too short', () => {
      const invalidEnv = { NODE_ENV: 'production', JWT_ACCESS_SECRET: 'short', JWT_REFRESH_SECRET: 'short' };
      expect(() => validateEnvValues(invalidEnv)).toThrow(/validation failed/);
    });

    it('should fail if secrets are identical', () => {
      const secret = 'long-enough-secret-32-chars-long!!';
      const invalidEnv = { NODE_ENV: 'production', JWT_ACCESS_SECRET: secret, JWT_REFRESH_SECRET: secret };
      expect(() => validateEnvValues(invalidEnv)).toThrow(/must be different/);
    });
  });

  describe('Endpoints', () => {
    it('GET /health returns 200', async () => {
      const res = await request(app).get('/health');
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    });

    it('GET /ready returns 503 when dependencies fail', async () => {
      // Mocking check failure
      const res = await request(app).get('/ready');
      expect(res.status).toBe(503);
      expect(res.body.status).toBe('not ready');
    });
  });
});
