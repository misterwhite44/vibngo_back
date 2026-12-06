/**
 * Bout en bout sur les bases de dev (docker compose up -d + npm run seed).
 * Chaque test crée ses propres comptes (emails aléatoires) : rien à nettoyer à la main.
 */
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { configureApp, EventStreams, loadDevEnv, REDIS_CORE } from '@triply/common';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

loadDevEnv();
const { AppModule } = await import('../src/app.module.js');

let app: INestApplication;
let http: ReturnType<typeof request>;

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init();
  http = request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
});

const newEmail = () => `e2e-${randomUUID()}@triply.test`;
const password = 'motdepasse-e2e';

async function signup() {
  const email = newEmail();
  const reg = await http.post('/api/v1/auth/register').send({ email, password }).expect(201);
  const login = await http.post('/api/v1/auth/login').send({ email: email.toUpperCase(), password }).expect(200);
  return { email, id: reg.body.id as string, ...(login.body as { accessToken: string; refreshToken: string }) };
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('auth', () => {
  it('registers, rejects a duplicate email whatever its case, logs in', async () => {
    const u = await signup();
    await http.post('/api/v1/auth/register').send({ email: u.email.toUpperCase(), password }).expect(409);
    const me = await http.get('/api/v1/users/me').set(auth(u.accessToken)).expect(200);
    expect(me.body).toMatchObject({ id: u.id, email: u.email, phone: null, status: 'active' });
  });

  it('answers 401 problem+json without a token or with a wrong password', async () => {
    const res = await http.get('/api/v1/users/me').expect(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 401, code: 'unauthenticated' });
    expect(res.body.correlationId).toBeTruthy();
    const u = await signup();
    await http.post('/api/v1/auth/login').send({ email: u.email, password: 'mauvais-mdp' }).expect(401);
  });

  it('rotates the refresh token and closes the session when an old one is replayed', async () => {
    const u = await signup();
    const r1 = await http.post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(u.refreshToken);
    await http.get('/api/v1/users/me').set(auth(r1.body.accessToken)).expect(200);

    const replay = await http.post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    expect(replay.body.code).toBe('refresh_token_reused');
    await http.get('/api/v1/users/me').set(auth(r1.body.accessToken)).expect(401);
  });

  it('logout revokes the access token immediately', async () => {
    const u = await signup();
    await http.post('/api/v1/auth/logout').set(auth(u.accessToken)).expect(204);
    const res = await http.get('/api/v1/users/me').set(auth(u.accessToken)).expect(401);
    expect(res.body.code).toBe('session_revoked');
  });

  it('lists and closes sessions', async () => {
    const u = await signup();
    const second = await http.post('/api/v1/auth/login').send({ email: u.email, password }).expect(200);
    const list = await http.get('/api/v1/auth/sessions').set(auth(u.accessToken)).expect(200);
    expect(list.body.sessions).toHaveLength(2);
    const other = list.body.sessions.find((s: { current: boolean }) => !s.current);
    await http.delete(`/api/v1/auth/sessions/${other.id}`).set(auth(u.accessToken)).expect(204);
    await http.get('/api/v1/users/me').set(auth(second.body.accessToken)).expect(401);
    await http.delete('/api/v1/auth/sessions').set(auth(u.accessToken)).expect(204);
    await http.get('/api/v1/users/me').set(auth(u.accessToken)).expect(401);
  });
});

describe('account and settings', () => {
  it('updates the account and validates input with 422', async () => {
    const u = await signup();
    const res = await http.patch('/api/v1/users/me').set(auth(u.accessToken)).send({ phone: '+33612345678' }).expect(200);
    expect(res.body.phone).toBe('+33612345678');
    const bad = await http.patch('/api/v1/users/me').set(auth(u.accessToken)).send({ email: 'pas-un-email', role: 'admin' }).expect(422);
    expect(bad.body.errors.map((e: { field: string }) => e.field).sort()).toEqual(['email', 'role']);
  });

  it('returns default settings and applies a partial update', async () => {
    const u = await signup();
    const s = await http.get('/api/v1/users/me/settings').set(auth(u.accessToken)).expect(200);
    expect(s.body).toEqual({
      notificationsEnabled: true,
      geolocationEnabled: false,
      communityVisible: true,
      privacyLevel: 'standard',
      offlineModeEnabled: false,
    });
    const up = await http.patch('/api/v1/users/me/settings').set(auth(u.accessToken)).send({ privacyLevel: 'strict' }).expect(200);
    expect(up.body).toMatchObject({ privacyLevel: 'strict', notificationsEnabled: true });
  });

  it('soft-deletes the account, closes sessions and publishes user.deleted', async () => {
    const u = await signup();
    const redis = app.get<Redis>(REDIS_CORE);
    await http.delete('/api/v1/users/me').set(auth(u.accessToken)).expect(204);
    await http.get('/api/v1/users/me').set(auth(u.accessToken)).expect(401);
    await http.post('/api/v1/auth/login').send({ email: u.email, password }).expect(401);
    // L'email est libéré (anonymisé) : un nouveau compte peut le reprendre
    await http.post('/api/v1/auth/register').send({ email: u.email, password }).expect(201);

    const last = await redis.xrevrange(EventStreams.userDeleted, '+', '-', 'COUNT', 20);
    const payloads = last.map(([, f]) => JSON.parse(f[1]));
    expect(payloads.some((p) => p.userId === u.id)).toBe(true);
  });
});

describe('traveler profile', () => {
  it('needs every question, then computes the dominant type and six scores', async () => {
    const u = await signup();
    await http.get('/api/v1/users/me/type').set(auth(u.accessToken)).expect(404);

    const q = await http.get('/api/v1/users/me/questionnaire').set(auth(u.accessToken)).expect(200);
    const questions = q.body.questions as { id: string; axis: string }[];
    expect(questions.length).toBeGreaterThan(0);

    const partial = await http
      .post('/api/v1/users/me/questionnaire')
      .set(auth(u.accessToken))
      .send({ answers: [{ questionId: questions[0].id, value: 3 }] })
      .expect(422);
    expect(partial.body.code).toBe('questionnaire_incomplete');

    // Tout à fond sur découverte et intensité, le reste au minimum
    const answers = questions.map((qq) => ({
      questionId: qq.id,
      value: ['decouverte', 'intensite'].includes(qq.axis) ? 5 : 1,
    }));
    const t = await http.post('/api/v1/users/me/questionnaire').set(auth(u.accessToken)).send({ answers }).expect(200);
    expect(Object.keys(t.body.scores).sort()).toEqual(
      ['confort', 'decouverte', 'intensite', 'planification', 'social', 'urbanite'],
    );
    expect(t.body.dominantType).toBe('explorateur');

    const again = await http.get('/api/v1/users/me/type').set(auth(u.accessToken)).expect(200);
    expect(again.body.dominantType).toBe('explorateur');
  });

  it('serves the profile to other services only with the service token', async () => {
    const u = await signup();
    await http.get(`/api/v1/internal/users/${u.id}/type`).set(auth(u.accessToken)).expect(403);
    await http
      .get(`/api/v1/internal/users/${u.id}/type`)
      .set('X-Service-Token', process.env.INTERNAL_SERVICE_TOKEN!)
      .expect(404);
  });
});

describe('notifications', () => {
  it('lists an empty page and 404s on an unknown notification', async () => {
    const u = await signup();
    const list = await http.get('/api/v1/notifications?limit=5').set(auth(u.accessToken)).expect(200);
    expect(list.body).toEqual({ notifications: [] });
    await http.patch(`/api/v1/notifications/${randomUUID()}/read`).set(auth(u.accessToken)).expect(404);
  });
});
