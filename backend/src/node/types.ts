import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';

declare module 'fastify' {
  interface FastifyInstance {
    db: Pool;
    authenticate: (request: FastifyRequest) => Promise<void>;
  }
  interface FastifyRequest {
    user: TokenClaims;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: TokenClaims;
    user: TokenClaims;
  }
}

export interface TokenClaims {
  sub: string;
  userId: string;
  fullName: string;
  pharmacyId?: string;
  roles: string[];
}

export interface AppInstance extends FastifyInstance {
  db: Pool;
}

export interface AuthenticatedRequest extends FastifyRequest {
  user: TokenClaims;
}

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly errorCode: string,
    message: string,
    public readonly validationErrors?: Record<string, string>,
  ) {
    super(message);
  }
}

export function success(
  reply: FastifyReply,
  data: unknown,
  message = 'Operation completed successfully',
  statusCode = 200,
) {
  return reply.code(statusCode).send({
    success: true,
    message,
    data,
    statusCode,
    timestamp: new Date().toISOString(),
  });
}

export function requirePharmacy(request: FastifyRequest): string {
  const pharmacyId = (request.user as TokenClaims | undefined)?.pharmacyId;
  if (!pharmacyId) {
    throw new HttpError(403, 'PHARMACY_REQUIRED', 'A pharmacy membership is required');
  }
  return pharmacyId;
}

export function requireRole(request: FastifyRequest, ...roles: string[]) {
  const claims = request.user as TokenClaims | undefined;
  if (!claims || !roles.some((role) => claims.roles.includes(role))) {
    throw new HttpError(403, 'ACCESS_DENIED', 'Insufficient role permissions');
  }
}
