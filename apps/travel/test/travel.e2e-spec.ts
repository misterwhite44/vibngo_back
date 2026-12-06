/**
 * Bout en bout sur les bases de dev (docker compose up -d + npm run seed).
 * Les jetons sont fabriqués ici comme Identity les émet (session dans redis-core + JWT
 * signé avec le même secret) : Travel se teste sans démarrer Identity.
 */
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { configureApp, loadDevEnv, REDIS_CORE, SessionKeys } from '@triply/common';
import type { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

loadDevEnv();
process.env.TRAVEL_EVENTS_DISABLED = 'true';
const { AppModule } = await import('../src/app.module.js');
const { IdentityClient } = await import('../src/catalog/identity.client.js');
const { PrismaService } = await import('../src/prisma/prisma.service.js');
const { UserDeletedConsumer } = await import('../src/events/user-deleted.consumer.js');

let app: INestApplication;
let http: ReturnType<typeof request>;
let prisma: InstanceType<typeof PrismaService>;
const dominantTypes = new Map<string, string>();

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(IdentityClient)
    .useValue({ dominantType: async (id: string) => dominantTypes.get(id) ?? null })
    .compile();
  app = configureApp(mod.createNestApplication());
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
});

afterAll(async () => {
  await app?.close();
});

async function newUser() {
  const id = randomUUID();
  const sid = randomUUID();
  const redis = app.get<Redis>(REDIS_CORE);
  await redis.hset(SessionKeys.session(sid), { userId: id, refreshHash: 'x', createdAt: new Date().toISOString() });
  await redis.expire(SessionKeys.session(sid), 600);
  const token = await app.get(JwtService).signAsync({ sub: id, sid, jti: randomUUID() }, { expiresIn: 600, issuer: 'triply-identity' });
  return { id, headers: { Authorization: `Bearer ${token}` } };
}

const internal = () => ({ 'X-Service-Token': process.env.INTERNAL_SERVICE_TOKEN! });

async function catalog() {
  const dests = await http.get('/api/v1/destinations?search=marais').set((await newUser()).headers).expect(200);
  const marais = dests.body.destinations[0];
  const acts = await prisma.activity.findMany({ where: { destinationId: marais.id }, orderBy: { name: 'asc' } });
  return { marais, cityId: marais.cityId as string, activities: acts };
}

/** Crée un voyage comme IA le fait à la confirmation d'une proposition. */
async function createTrip(ownerId: string, guests: string[] = []) {
  const { cityId, activities } = await catalog();
  const body = {
    userId: ownerId,
    proposalId: `proposal-${randomUUID()}`,
    title: 'Week-end à Paris',
    destinationCityId: cityId,
    startDate: '2027-05-01',
    endDate: '2027-05-03',
    transportMode: 'train',
    travelersUserIds: guests,
    days: [
      {
        dayIndex: 1,
        date: '2027-05-01',
        steps: [
          { sequence: 1, type: 'activity', activityId: activities[0].id, startTime: '2027-05-01T09:00:00Z', endTime: '2027-05-01T11:00:00Z' },
          { sequence: 2, type: 'meal' },
          { sequence: 3, type: 'activity', activityId: activities[1].id },
        ],
      },
      { dayIndex: 2, date: '2027-05-02', steps: [{ sequence: 1, type: 'accommodation' }] },
    ],
    transports: [{ leg: 'outbound', mode: 'train', toCityId: cityId, departsAt: '2027-05-01T07:00:00Z', arrivesAt: '2027-05-01T08:30:00Z' }],
  };
  const res = await http.post('/api/v1/internal/trips').set(internal()).send(body).expect(201);
  return { body, trip: res.body.trip };
}

describe('catalog', () => {
  it('lists, filters and paginates destinations', async () => {
    const u = await newUser();
    const all = await http.get('/api/v1/destinations?limit=2').set(u.headers).expect(200);
    expect(all.body.destinations).toHaveLength(2);
    expect(all.body.nextCursor).toBeTruthy();
    const next = await http.get(`/api/v1/destinations?limit=2&cursor=${all.body.nextCursor}`).set(u.headers).expect(200);
    expect(next.body.destinations[0].id).not.toBe(all.body.destinations[1].id);

    const it = await http.get('/api/v1/destinations?country=it').set(u.headers).expect(200);
    expect(it.body.destinations.map((d: { name: string }) => d.name)).toEqual(['Trastevere']);
    await http.get('/api/v1/destinations?cursor=@@@').set(u.headers).expect(422);
  });

  it('returns a destination, its activities and an activity sheet', async () => {
    const u = await newUser();
    const { marais } = await catalog();
    const d = await http.get(`/api/v1/destinations/${marais.id}`).set(u.headers).expect(200);
    expect(d.body.city).toMatchObject({ name: 'Paris' });

    const acts = await http.get(`/api/v1/destinations/${marais.id}/activities?category=museum`).set(u.headers).expect(200);
    expect(acts.body.activities).toEqual([
      expect.objectContaining({ name: 'Musée Picasso', category: 'museum', recommendedProfiles: ['explorateur'] }),
    ]);

    const sheet = await http.get(`/api/v1/activities/${acts.body.activities[0].id}`).set(u.headers).expect(200);
    expect(sheet.body).toMatchObject({ name: 'Musée Picasso', media: [], averageRating: null });
    await http.get(`/api/v1/activities/${randomUUID()}`).set(u.headers).expect(404);
  });

  it('filters recommended activities with the caller traveler type', async () => {
    const u = await newUser();
    const { marais } = await catalog();
    const none = await http.get(`/api/v1/destinations/${marais.id}/activities?recommended=true`).set(u.headers).expect(200);
    expect(none.body.activities).toEqual([]);
    dominantTypes.set(u.id, 'epicurien');
    const rec = await http.get(`/api/v1/destinations/${marais.id}/activities?recommended=true`).set(u.headers).expect(200);
    expect(rec.body.activities.length).toBeGreaterThan(0);
    for (const a of rec.body.activities) expect(a.recommendedProfiles).toContain('epicurien');
  });
});

describe('trips', () => {
  it('creates a trip from a proposal, idempotently', async () => {
    const owner = await newUser();
    const { body, trip } = await createTrip(owner.id);
    expect(trip).toMatchObject({ title: 'Week-end à Paris', status: 'generated', startDate: '2027-05-01', endDate: '2027-05-03' });
    expect(trip.days[0].steps.map((s: { sequence: number }) => s.sequence)).toEqual([1, 2, 3]);
    expect(trip.transport).toHaveLength(1);

    const again = await http.post('/api/v1/internal/trips').set(internal()).send(body).expect(200);
    expect(again.body.trip.id).toBe(trip.id);
    await http.post('/api/v1/internal/trips').send(body).expect(403);
  });

  it('rejects an incoherent proposal', async () => {
    const owner = await newUser();
    const { cityId } = await catalog();
    const res = await http
      .post('/api/v1/internal/trips')
      .set(internal())
      .send({
        userId: owner.id,
        proposalId: randomUUID(),
        destinationCityId: cityId,
        startDate: '2027-05-01',
        endDate: '2027-05-02',
        days: [{ dayIndex: 1, date: '2027-05-01', steps: [{ sequence: 2, type: 'meal' }] }],
      })
      .expect(422);
    expect(res.body.code).toBe('invalid_sequence');
  });

  it('lists trips for owner and guests only, 404 for anyone else', async () => {
    const owner = await newUser();
    const guest = await newUser();
    const stranger = await newUser();
    const { trip } = await createTrip(owner.id, [guest.id]);

    for (const u of [owner, guest]) {
      const list = await http.get('/api/v1/trips').set(u.headers).expect(200);
      expect(list.body.trips.map((t: { id: string }) => t.id)).toContain(trip.id);
      await http.get(`/api/v1/trips/${trip.id}`).set(u.headers).expect(200);
    }
    await http.get(`/api/v1/trips/${trip.id}`).set(stranger.headers).expect(404);
    await http.patch(`/api/v1/trips/${trip.id}`).set(guest.headers).send({ title: 'x' }).expect(403);
    await http.delete(`/api/v1/trips/${trip.id}`).set(stranger.headers).expect(404);
  });

  it('moves the days with the start date and refuses a too short trip', async () => {
    const owner = await newUser();
    const { trip } = await createTrip(owner.id);
    const moved = await http
      .patch(`/api/v1/trips/${trip.id}`)
      .set(owner.headers)
      .send({ startDate: '2027-05-02', endDate: '2027-05-04', budget: 450.5 })
      .expect(200);
    expect(moved.body.days.map((d: { date: string }) => d.date)).toEqual(['2027-05-02', '2027-05-03']);
    expect(moved.body.budget).toBe(450.5);

    const short = await http.patch(`/api/v1/trips/${trip.id}`).set(owner.headers).send({ endDate: '2027-05-02' }).expect(422);
    expect(short.body.code).toBe('trip_days_out_of_range');
  });

  it('edits a step and renumbers the day when a step is deleted', async () => {
    const owner = await newUser();
    const { trip } = await createTrip(owner.id);
    const { activities } = await catalog();
    const [s1, s2, s3] = trip.days[0].steps;

    const edited = await http
      .patch(`/api/v1/trips/${trip.id}/steps/${s1.id}`)
      .set(owner.headers)
      .send({ activityId: activities[2].id })
      .expect(200);
    expect(edited.body).toMatchObject({ activityId: activities[2].id, status: 'modified' });

    await http.delete(`/api/v1/trips/${trip.id}/steps/${s2.id}`).set(owner.headers).expect(204);
    const after = await http.get(`/api/v1/trips/${trip.id}`).set(owner.headers).expect(200);
    expect(after.body.days[0].steps.map((s: { id: string; sequence: number }) => [s.id, s.sequence])).toEqual([
      [s1.id, 1],
      [s3.id, 2],
    ]);
    await http.delete(`/api/v1/trips/${trip.id}/steps/${s2.id}`).set(owner.headers).expect(404);
  });

  it('adds bookings and refuses a duplicate reference', async () => {
    const owner = await newUser();
    const { trip } = await createTrip(owner.id);
    const b = { category: 'train', provider: 'SNCF', referenceCode: 'ABC123' };
    const res = await http.post(`/api/v1/trips/${trip.id}/bookings`).set(owner.headers).send(b).expect(201);
    expect(res.body).toMatchObject({ ...b, status: 'pending' });
    await http.post(`/api/v1/trips/${trip.id}/bookings`).set(owner.headers).send(b).expect(422);
    const t = await http.get(`/api/v1/trips/${trip.id}`).set(owner.headers).expect(200);
    expect(t.body.bookings).toHaveLength(1);
  });

  it('shows finished trips in the history and deletes a trip', async () => {
    const owner = await newUser();
    const { trip } = await createTrip(owner.id);
    await http.patch(`/api/v1/trips/${trip.id}`).set(owner.headers).send({ status: 'completed' }).expect(200);
    const upcoming = await http.get('/api/v1/trips').set(owner.headers).expect(200);
    expect(upcoming.body.trips).toEqual([]);
    const history = await http.get('/api/v1/trips/history').set(owner.headers).expect(200);
    expect(history.body.trips.map((t: { id: string }) => t.id)).toEqual([trip.id]);

    await http.delete(`/api/v1/trips/${trip.id}`).set(owner.headers).expect(204);
    await http.get(`/api/v1/trips/${trip.id}`).set(owner.headers).expect(404);
  });
});

describe('journal', () => {
  it('adds entries with photos, by day or by step, and requests an export', async () => {
    const owner = await newUser();
    const { trip } = await createTrip(owner.id);
    const step = trip.days[0].steps[0];

    await http.post(`/api/v1/trips/${trip.id}/journal`).set(owner.headers).send({}).expect(422);
    const e1 = await http
      .post(`/api/v1/trips/${trip.id}/journal`)
      .set(owner.headers)
      .send({ stepId: step.id, text: 'Superbe musée', photoUrls: ['https://cdn.example/1.jpg', 'https://cdn.example/2.jpg'] })
      .expect(201);
    expect(e1.body).toMatchObject({ dayIndex: 1, stepId: step.id, photos: ['https://cdn.example/1.jpg', 'https://cdn.example/2.jpg'] });
    await http.post(`/api/v1/trips/${trip.id}/journal`).set(owner.headers).send({ dayIndex: 2, summaryWord: 'repos' }).expect(201);
    await http.post(`/api/v1/trips/${trip.id}/journal`).set(owner.headers).send({ dayIndex: 9, text: 'x' }).expect(404);

    const list = await http.get(`/api/v1/trips/${trip.id}/journal`).set(owner.headers).expect(200);
    expect(list.body.entries.map((e: { dayIndex: number }) => e.dayIndex)).toEqual([1, 2]);

    const ex = await http.get(`/api/v1/trips/${trip.id}/journal/export`).set(owner.headers).expect(202);
    const ex2 = await http.get(`/api/v1/trips/${trip.id}/journal/export`).set(owner.headers).expect(202);
    expect(ex2.body.exportId).toBe(ex.body.exportId);
  });
});

describe('favorites and reviews', () => {
  it('upserts favorites on existing targets only', async () => {
    const u = await newUser();
    const { marais } = await catalog();
    const f = await http.post('/api/v1/favorites').set(u.headers).send({ targetType: 'destination', targetId: marais.id }).expect(201);
    const f2 = await http
      .post('/api/v1/favorites')
      .set(u.headers)
      .send({ targetType: 'destination', targetId: marais.id, status: 'considered' })
      .expect(201);
    expect(f2.body).toMatchObject({ id: f.body.id, status: 'considered' });
    await http.post('/api/v1/favorites').set(u.headers).send({ targetType: 'city', targetId: randomUUID() }).expect(422);

    const list = await http.get('/api/v1/favorites').set(u.headers).expect(200);
    expect(list.body.favorites).toHaveLength(1);
    const other = await newUser();
    await http.delete(`/api/v1/favorites/${f.body.id}`).set(other.headers).expect(404);
    await http.delete(`/api/v1/favorites/${f.body.id}`).set(u.headers).expect(204);
  });

  it('keeps one review per user and activity, and computes the average', async () => {
    const { activities } = await catalog();
    const act = activities[0].id;
    const a = await newUser();
    const b = await newUser();
    const before = await http.get(`/api/v1/activities/${act}/reviews?limit=100`).set(a.headers).expect(200);
    const n = before.body.reviews.length;

    await http.post(`/api/v1/activities/${act}/reviews`).set(a.headers).send({ rating: 2 }).expect(201);
    const ra = await http.post(`/api/v1/activities/${act}/reviews`).set(a.headers).send({ rating: 4, comment: 'Bien' }).expect(201);
    await http.post(`/api/v1/activities/${act}/reviews`).set(b.headers).send({ rating: 6 }).expect(422);
    await http.post(`/api/v1/activities/${act}/reviews`).set(b.headers).send({ rating: 5 }).expect(201);

    const after = await http.get(`/api/v1/activities/${act}/reviews?limit=100`).set(a.headers).expect(200);
    expect(after.body.reviews).toHaveLength(n + 2);
    expect(after.body.averageRating).toBeGreaterThan(0);

    await http.delete(`/api/v1/reviews/${ra.body.id}`).set(b.headers).expect(404);
    await http.delete(`/api/v1/reviews/${ra.body.id}`).set(a.headers).expect(204);
  });
});

describe('user.deleted', () => {
  it('purges the user data from the travel schema', async () => {
    const owner = await newUser();
    const guest = await newUser();
    const { trip } = await createTrip(owner.id, [guest.id]);
    const { activities } = await catalog();
    await http.post(`/api/v1/activities/${activities[0].id}/reviews`).set(owner.headers).send({ rating: 3 }).expect(201);

    await app.get(UserDeletedConsumer).purge(owner.id);

    expect(await prisma.trip.count({ where: { id: trip.id } })).toBe(0);
    expect(await prisma.review.count({ where: { userId: owner.id } })).toBe(0);
    await http.get(`/api/v1/trips/${trip.id}`).set(guest.headers).expect(404);
  });
});
