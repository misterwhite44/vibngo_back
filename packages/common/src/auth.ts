import {
  applyDecorators,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { Redis } from 'ioredis';
import { timingSafeEqual } from 'node:crypto';
import { InjectRedisCore } from './redis.js';
import { ApiInternal } from './swagger.js';
import { forbidden, unauthorized, unavailable } from './problem.js';

/** Contenu du jeton d'accès émis par Identity. */
export interface AccessTokenPayload {
  /** id de l'utilisateur (identity.users.id) */
  sub: string;
  /** id de session (clé Redis identity:session:<sid>) */
  sid: string;
  /** id unique du jeton, pour la révocation */
  jti: string;
}

export interface AuthUser {
  id: string;
  sessionId: string;
  tokenId: string;
  tokenExp: number;
}

/** Clés Redis des sessions, propriété d'Identity (doc/api/redis/schemas.md). */
export const SessionKeys = {
  session: (sid: string) => `identity:session:${sid}`,
  userSessions: (userId: string) => `identity:user-sessions:${userId}`,
  revoked: (jti: string) => `identity:session:revoked:${jti}`,
};

const IS_PUBLIC = 'triply:isPublic';
const IS_INTERNAL = 'triply:isInternal';

/** Route sans jeton utilisateur (register, login, refresh). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Route `/internal/...` : jeton de service, jamais exposée par la gateway. */
export const Internal = () => applyDecorators(SetMetadata(IS_INTERNAL, true), ApiInternal());

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
  if (!req.user) throw unauthorized();
  return req.user;
});

export const SERVICE_TOKEN_HEADER = 'x-service-token';

const sameSecret = (a: string, b: string) => {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
};

/**
 * Garde globale de chaque microservice.
 *
 * Tant que la gateway n'existe pas, chaque service vérifie lui-même ce qu'elle vérifiera :
 * signature et expiration du JWT, puis session toujours ouverte et jeton non révoqué dans
 * redis-core. Si Redis ne répond pas, on refuse (503) plutôt que d'accepter un jeton
 * peut-être révoqué (doc/api/redis/schemas.md).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @InjectRedisCore() private readonly redis: Redis,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();

    if (this.reflector.getAllAndOverride<boolean>(IS_INTERNAL, targets)) {
      const expected = process.env.INTERNAL_SERVICE_TOKEN;
      const given = req.headers[SERVICE_TOKEN_HEADER];
      if (!expected || typeof given !== 'string' || !sameSecret(given, expected)) {
        throw forbidden('invalid_service_token', 'Jeton de service invalide');
      }
      return true;
    }
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthorized();

    let payload: AccessTokenPayload & { exp: number };
    try {
      payload = await this.jwt.verifyAsync(header.slice(7));
    } catch {
      throw unauthorized('invalid_token', 'Jeton invalide ou expiré');
    }
    if (!payload.sub || !payload.sid || !payload.jti) throw unauthorized('invalid_token', 'Jeton invalide');

    let revoked: number;
    let sessionOpen: number;
    try {
      [revoked, sessionOpen] = await Promise.all([
        this.redis.exists(SessionKeys.revoked(payload.jti)),
        this.redis.exists(SessionKeys.session(payload.sid)),
      ]);
    } catch {
      throw unavailable('Vérification de session impossible');
    }
    if (revoked || !sessionOpen) throw unauthorized('session_revoked', 'Session révoquée');

    req.user = { id: payload.sub, sessionId: payload.sid, tokenId: payload.jti, tokenExp: payload.exp };
    return true;
  }
}
