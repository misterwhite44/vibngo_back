import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRedisCore, SessionKeys, unauthorized, type AccessTokenPayload } from '@triply/common';
import { Redis } from 'ioredis';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/**
 * Sessions dans redis-core (doc/api/redis/schemas.md) :
 *
 *   identity:session:<sid>          hash { userId, refreshHash, createdAt, lastSeenAt }, TTL = durée du refresh
 *   identity:user-sessions:<userId> set des sid de l'utilisateur
 *   identity:session:revoked:<jti>  marqueur de révocation, TTL = validité restante du jeton
 *
 * Le refresh token est `<sid>.<secret>` ; seul le SHA-256 du secret est stocké. Il tourne à
 * chaque refresh ; présenter un ancien secret ferme la session (vol probable).
 */
@Injectable()
export class SessionsService {
  readonly accessTtl = Number(process.env.JWT_ACCESS_TTL_SECONDS ?? 900);
  readonly refreshTtl = Number(process.env.REFRESH_TTL_DAYS ?? 30) * 86_400;

  constructor(
    private readonly jwt: JwtService,
    @InjectRedisCore() private readonly redis: Redis,
  ) {}

  async open(userId: string): Promise<TokenPair> {
    const sid = randomUUID();
    const secret = randomBytes(32).toString('base64url');
    const now = new Date().toISOString();
    await this.redis
      .multi()
      .hset(SessionKeys.session(sid), { userId, refreshHash: sha256(secret), createdAt: now, lastSeenAt: now })
      .expire(SessionKeys.session(sid), this.refreshTtl)
      .sadd(SessionKeys.userSessions(userId), sid)
      .expire(SessionKeys.userSessions(userId), this.refreshTtl)
      .exec();
    return { ...(await this.accessToken(userId, sid)), refreshToken: `${sid}.${secret}` };
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const [sid, secret] = refreshToken.split('.');
    if (!sid || !secret) throw unauthorized('invalid_refresh_token', 'Refresh token invalide');
    const session = await this.redis.hgetall(SessionKeys.session(sid));
    if (!session.userId) throw unauthorized('invalid_refresh_token', 'Refresh token invalide ou expiré');

    const given = Buffer.from(sha256(secret));
    const stored = Buffer.from(session.refreshHash ?? '');
    if (given.length !== stored.length || !timingSafeEqual(given, stored)) {
      await this.close(session.userId, sid);
      throw unauthorized('refresh_token_reused', 'Refresh token déjà utilisé : session fermée');
    }

    const next = randomBytes(32).toString('base64url');
    await this.redis
      .multi()
      .hset(SessionKeys.session(sid), { refreshHash: sha256(next), lastSeenAt: new Date().toISOString() })
      .expire(SessionKeys.session(sid), this.refreshTtl)
      .exec();
    return { ...(await this.accessToken(session.userId, sid)), refreshToken: `${sid}.${next}` };
  }

  async list(userId: string, currentSid: string) {
    const sids = await this.redis.smembers(SessionKeys.userSessions(userId));
    const sessions = [];
    for (const sid of sids) {
      const s = await this.redis.hgetall(SessionKeys.session(sid));
      if (!s.userId) {
        await this.redis.srem(SessionKeys.userSessions(userId), sid);
        continue;
      }
      sessions.push({ id: sid, createdAt: s.createdAt, lastSeenAt: s.lastSeenAt ?? null, current: sid === currentSid });
    }
    sessions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return sessions;
  }

  /** Ferme une session : le jeton d'accès en cours est refusé dès la requête suivante. */
  async close(userId: string, sid: string): Promise<boolean> {
    const owner = await this.redis.hget(SessionKeys.session(sid), 'userId');
    if (owner !== userId) return false;
    await this.redis.multi().del(SessionKeys.session(sid)).srem(SessionKeys.userSessions(userId), sid).exec();
    return true;
  }

  async closeAll(userId: string): Promise<void> {
    const sids = await this.redis.smembers(SessionKeys.userSessions(userId));
    const m = this.redis.multi();
    for (const sid of sids) m.del(SessionKeys.session(sid));
    await m.del(SessionKeys.userSessions(userId)).exec();
  }

  /** Marqueur de révocation du jeton courant, gardé jusqu'à son expiration. */
  async revokeToken(jti: string, exp: number): Promise<void> {
    const ttl = Math.max(1, exp - Math.floor(Date.now() / 1000));
    await this.redis.set(SessionKeys.revoked(jti), JSON.stringify({ revokedAt: new Date().toISOString() }), 'EX', ttl);
  }

  private async accessToken(userId: string, sid: string) {
    const payload: AccessTokenPayload = { sub: userId, sid, jti: randomUUID() };
    const accessToken = await this.jwt.signAsync(payload, { expiresIn: this.accessTtl });
    return { accessToken, expiresIn: this.accessTtl };
  }
}
