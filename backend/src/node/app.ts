import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { Pool } from 'pg';
import { HttpError } from './types.js';
import { registerRoutes } from './routes.js';

export interface AppOptions {
  db?: Pool;
  jwtSecret?: string;
  logger?: boolean;
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? true });
  const db = options.db ?? new Pool({
    connectionString: process.env.DATABASE_URL,
    host: process.env.PGHOST,
    port: process.env.PGPORT ? Number(process.env.PGPORT) : undefined,
    database: process.env.PGDATABASE,
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : undefined,
  });
  const jwtSecret = options.jwtSecret ?? process.env.JWT_SECRET ?? 'pharmaguard-dev-secret-key-32chars-min';
  if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET && !options.jwtSecret) {
    throw new Error('JWT_SECRET must be set in production');
  }
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');

  app.decorate('db', db);
  await app.register(cors, {
    origin: [
      'http://localhost:5173',
      'http://localhost:3000',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:3000',
    ],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  await app.register(jwt, { secret: jwtSecret, sign: { expiresIn: process.env.JWT_EXPIRY ?? '24h' } });
  await app.register(swagger, {
    openapi: {
      info: { title: 'PharmaGuard API', version: '1.0.0' },
      servers: [{ url: '/' }],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
    },
  });
  await app.register(swaggerUi, {
    routePrefix: '/swagger-ui.html',
    uiConfig: { url: '/v3/api-docs' },
  });

  app.decorate('authenticate', async (request: FastifyRequest) => {
    await request.jwtVerify();
  });

  app.addHook('onRoute', (routeOptions) => {
    routeOptions.schema = {
      ...routeOptions.schema,
      tags: routeOptions.schema?.tags ?? ['PharmaGuard API'],
      summary: routeOptions.schema?.summary ?? `${routeOptions.method} ${routeOptions.url}`,
    };
  });

  app.setErrorHandler((error, request, reply) => {
    const frameworkError = error instanceof Error
      ? error as Error & { statusCode?: number; code?: string; validation?: unknown }
      : undefined;
    if (error instanceof HttpError) {
      const data: Record<string, unknown> = {
        errorCode: error.errorCode,
        message: error.message,
        path: request.url,
        timestamp: new Date().toISOString(),
      };
      if (error.validationErrors) data.validationErrors = error.validationErrors;
      return reply.code(error.statusCode).send({
        success: false,
        message: error.message,
        data,
        statusCode: error.statusCode,
        timestamp: new Date().toISOString(),
      });
    }

    if (frameworkError?.validation) {
      return reply.code(400).send({
        success: false,
        message: 'Validation failed',
        data: {
          errorCode: 'VALIDATION_FAILED',
          message: frameworkError.message,
          path: request.url,
          timestamp: new Date().toISOString(),
        },
        statusCode: 400,
        timestamp: new Date().toISOString(),
      });
    }

    if (frameworkError?.statusCode === 401 || frameworkError?.code?.startsWith('FST_JWT_')) {
      return reply.code(401).send({
        success: false,
        message: 'Unauthorized',
        data: {
          errorCode: 'UNAUTHORIZED',
          message: 'Authentication is required or the supplied token is invalid',
          path: request.url,
          timestamp: new Date().toISOString(),
        },
        statusCode: 401,
        timestamp: new Date().toISOString(),
      });
    }

    request.log.error({ err: error }, 'Unhandled request error');
    return reply.code(500).send({
      success: false,
      message: 'Internal Server Error',
      data: {
        errorCode: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred. Please contact system administrator.',
        path: request.url,
        timestamp: new Date().toISOString(),
      },
      statusCode: 500,
      timestamp: new Date().toISOString(),
    });
  });

  await registerRoutes(app);
  app.addHook('onClose', async () => {
    if (!options.db) await db.end();
  });
  return app;
}
