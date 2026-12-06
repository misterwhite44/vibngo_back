import { Injectable } from '@nestjs/common';
import { decodeCursor, fromDateOnly, notFound, page, toDateOnly, unprocessable } from '@triply/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TripAccess } from './trip-access.js';
import { stepOut, TRIP_DETAIL_INCLUDE, tripDetail, tripSummary } from './trip.mapper.js';
import type { CreateBookingDto, CreateTripDto, TripsQuery, UpdateStepDto, UpdateTripDto } from './trips.dto.js';

const DAY_MS = 86_400_000;
const UPCOMING = ['draft', 'generated', 'active'];
const PAST = ['completed', 'archived'];

@Injectable()
export class TripsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: TripAccess,
  ) {}

  /** `GET /trips` (actifs / à venir) et `GET /trips/history` (terminés). */
  async list(userId: string, q: TripsQuery, history: boolean) {
    const statuses = q.status ? [q.status] : history ? PAST : UPCOMING;
    const cursor = decodeCursor<{ id: string }>(q.cursor);
    const rows = await this.prisma.trip.findMany({
      where: { travelers: { some: { userId } }, status: { in: statuses } },
      orderBy: history ? [{ startDate: 'desc' }, { id: 'asc' }] : [{ startDate: 'asc' }, { id: 'asc' }],
      take: q.limit + 1,
      ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
      select: { id: true, title: true, status: true, startDate: true, endDate: true },
    });
    const { items, nextCursor } = page(rows, q.limit, (t) => ({ id: t.id }));
    return { trips: items.map(tripSummary), nextCursor };
  }

  async detail(tripId: string, userId: string) {
    await this.access.member(tripId, userId);
    return this.load(tripId);
  }

  async update(tripId: string, userId: string, dto: UpdateTripDto) {
    await this.access.owner(tripId, userId);
    const trip = await this.prisma.trip.findUniqueOrThrow({
      where: { id: tripId },
      include: { days: { select: { dayIndex: true } } },
    });
    const start = dto.startDate ? fromDateOnly(dto.startDate) : trip.startDate;
    const end = dto.endDate ? fromDateOnly(dto.endDate) : trip.endDate;
    if (end < start) throw unprocessable('invalid_dates', 'endDate doit être postérieure ou égale à startDate');

    const length = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
    const lastDay = Math.max(0, ...trip.days.map((d) => d.dayIndex));
    if (lastDay > length) {
      throw unprocessable('trip_days_out_of_range', `Le voyage a ${lastDay} jours planifiés : il ne peut pas durer ${length} jours`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.trip.update({
        where: { id: tripId },
        data: { title: dto.title, status: dto.status, budget: dto.budget, startDate: start, endDate: end },
      });
      if (start.getTime() !== trip.startDate.getTime() && trip.days.length) {
        // Les jours suivent la nouvelle date de début. Deux passes : l'unicité
        // (trip_id, date) n'est pas différable et deux jours décalés se croiseraient.
        await tx.$executeRaw`UPDATE trip_days SET date = date + 100000 WHERE trip_id = ${tripId}::uuid`;
        await tx.$executeRaw`
          UPDATE trip_days SET date = ${toDateOnly(start)}::date + (day_index - 1)
          WHERE trip_id = ${tripId}::uuid`;
      }
    });
    return this.load(tripId);
  }

  async remove(tripId: string, userId: string) {
    await this.access.owner(tripId, userId);
    await this.prisma.trip.delete({ where: { id: tripId } });
  }

  async updateStep(tripId: string, stepId: string, userId: string, dto: UpdateStepDto) {
    await this.access.member(tripId, userId);
    const step = await this.findStep(tripId, stepId);
    const activityChanged = dto.activityId !== undefined && dto.activityId !== step.activityId;
    if (dto.activityId && !(await this.prisma.activity.count({ where: { id: dto.activityId } }))) {
      throw unprocessable('unknown_activity', 'Activité inconnue');
    }
    const startTime = dto.startTime ? new Date(dto.startTime) : step.startTime;
    const endTime = dto.endTime ? new Date(dto.endTime) : step.endTime;
    if (startTime && endTime && endTime < startTime) {
      throw unprocessable('invalid_times', 'endTime doit être postérieure ou égale à startTime');
    }
    const updated = await this.prisma.tripStep.update({
      where: { id: stepId },
      data: {
        activityId: dto.activityId,
        startTime: dto.startTime ? startTime : undefined,
        endTime: dto.endTime ? endTime : undefined,
        notes: dto.notes,
        // Remplacer l'activité d'une étape la marque « modifiée », sauf statut explicite
        status: dto.status ?? (activityChanged ? 'modified' : undefined),
      },
    });
    return stepOut(updated);
  }

  /** Supprime une étape et renumérote les suivantes (rangs contigus, mcd-mld.md). */
  async removeStep(tripId: string, stepId: string, userId: string) {
    await this.access.member(tripId, userId);
    const step = await this.findStep(tripId, stepId);
    await this.prisma.$transaction(async (tx) => {
      await tx.tripStep.delete({ where: { id: stepId } });
      // trip_steps_day_sequence_key est DEFERRABLE : vérifiée en fin d'instruction
      await tx.$executeRaw`
        UPDATE trip_steps SET sequence = sequence - 1
        WHERE trip_day_id = ${step.tripDayId}::uuid AND sequence > ${step.sequence}`;
    });
  }

  async addBooking(tripId: string, userId: string, dto: CreateBookingDto) {
    await this.access.member(tripId, userId);
    if (dto.stepId) await this.findStep(tripId, dto.stepId);
    if (dto.referenceCode) {
      const dup = await this.prisma.booking.count({
        where: { tripId, category: dto.category, referenceCode: dto.referenceCode },
      });
      if (dup) throw unprocessable('booking_exists', 'Cette référence de réservation existe déjà pour ce voyage');
    }
    const b = await this.prisma.booking.create({
      data: {
        tripId,
        tripStepId: dto.stepId,
        category: dto.category,
        provider: dto.provider,
        referenceCode: dto.referenceCode,
        bookingUrl: dto.bookingUrl,
        reminderAt: dto.reminderAt ? new Date(dto.reminderAt) : undefined,
      },
    });
    return { id: b.id, category: b.category, provider: b.provider, referenceCode: b.referenceCode, status: b.status };
  }

  /**
   * Persiste une proposition confirmée (appelé par IA, route interne).
   * Idempotent sur `proposalId` : rejouer la confirmation renvoie le voyage existant.
   */
  async createFromProposal(dto: CreateTripDto): Promise<{ created: boolean; trip: ReturnType<typeof tripDetail> }> {
    const existing = await this.prisma.trip.findFirst({ where: { proposalId: dto.proposalId }, select: { id: true, userId: true } });
    if (existing) {
      if (existing.userId !== dto.userId) throw unprocessable('proposal_conflict', 'Proposition déjà confirmée par un autre utilisateur');
      return { created: false, trip: await this.load(existing.id) };
    }

    const start = fromDateOnly(dto.startDate);
    const end = fromDateOnly(dto.endDate);
    if (end < start) throw unprocessable('invalid_dates', 'endDate doit être postérieure ou égale à startDate');
    this.checkDays(dto, start, end);
    await this.checkReferences(dto);

    const guests = [...new Set(dto.travelersUserIds ?? [])].filter((id) => id !== dto.userId);
    try {
      const trip = await this.prisma.$transaction(async (tx) => {
        const t = await tx.trip.create({
          data: {
            userId: dto.userId,
            proposalId: dto.proposalId,
            title: dto.title,
            status: 'generated',
            startDate: start,
            endDate: end,
            budget: dto.budget,
            transportMode: dto.transportMode,
            originCityId: dto.originCityId,
            destinationCityId: dto.destinationCityId,
            travelers: {
              create: [{ userId: dto.userId, role: 'owner' }, ...guests.map((userId) => ({ userId, role: 'guest' }))],
            },
          },
        });
        for (const day of dto.days) {
          await tx.tripDay.create({
            data: {
              tripId: t.id,
              dayIndex: day.dayIndex,
              date: fromDateOnly(day.date),
              steps: {
                create: day.steps.map((s) => ({
                  sequence: s.sequence,
                  type: s.type,
                  activityId: s.activityId,
                  startTime: s.startTime ? new Date(s.startTime) : undefined,
                  endTime: s.endTime ? new Date(s.endTime) : undefined,
                  notes: s.notes,
                })),
              },
            },
          });
        }
        if (dto.transports?.length) {
          await tx.tripTransport.createMany({
            data: dto.transports.map((x) => ({
              tripId: t.id,
              leg: x.leg,
              mode: x.mode,
              fromCityId: x.fromCityId,
              toCityId: x.toCityId,
              departsAt: x.departsAt ? new Date(x.departsAt) : undefined,
              arrivesAt: x.arrivesAt ? new Date(x.arrivesAt) : undefined,
              distanceKm: x.distanceKm,
              durationMin: x.durationMin,
            })),
          });
        }
        return t;
      });
      return { created: true, trip: await this.load(trip.id) };
    } catch (e) {
      // Confirmation concurrente de la même proposition : trips_proposal_key l'a refusée
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return this.createFromProposal(dto);
      }
      throw e;
    }
  }

  private checkDays(dto: CreateTripDto, start: Date, end: Date) {
    const length = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
    const seen = new Set<number>();
    for (const d of dto.days) {
      if (d.dayIndex > length || seen.has(d.dayIndex)) {
        throw unprocessable('invalid_days', `dayIndex ${d.dayIndex} invalide ou en double`);
      }
      seen.add(d.dayIndex);
      const expected = toDateOnly(new Date(start.getTime() + (d.dayIndex - 1) * DAY_MS));
      if (d.date !== expected) throw unprocessable('invalid_days', `Le jour ${d.dayIndex} doit tomber le ${expected}`);
      const seqs = d.steps.map((s) => s.sequence).sort((a, b) => a - b);
      if (seqs.some((s, i) => s !== i + 1)) {
        throw unprocessable('invalid_sequence', `Jour ${d.dayIndex} : les étapes doivent être numérotées 1, 2, 3…`);
      }
      if (d.steps.some((s) => s.type === 'activity' && !s.activityId)) {
        throw unprocessable('activity_required', `Jour ${d.dayIndex} : une étape « activity » doit avoir un activityId`);
      }
    }
  }

  private async checkReferences(dto: CreateTripDto) {
    const cityIds = new Set([dto.destinationCityId]);
    if (dto.originCityId) cityIds.add(dto.originCityId);
    for (const x of dto.transports ?? []) {
      if (x.fromCityId) cityIds.add(x.fromCityId);
      if (x.toCityId) cityIds.add(x.toCityId);
    }
    const activityIds = new Set(dto.days.flatMap((d) => d.steps.map((s) => s.activityId).filter((id): id is string => !!id)));
    const [cities, activities] = await Promise.all([
      this.prisma.city.count({ where: { id: { in: [...cityIds] } } }),
      this.prisma.activity.count({ where: { id: { in: [...activityIds] } } }),
    ]);
    if (cities !== cityIds.size) throw unprocessable('unknown_city', 'Ville inconnue');
    if (activities !== activityIds.size) throw unprocessable('unknown_activity', 'Activité inconnue');
  }

  private async findStep(tripId: string, stepId: string) {
    const step = await this.prisma.tripStep.findFirst({ where: { id: stepId, day: { tripId } } });
    if (!step) throw notFound('Étape');
    return step;
  }

  private async load(tripId: string) {
    const t = await this.prisma.trip.findUnique({ where: { id: tripId }, include: TRIP_DETAIL_INCLUDE });
    if (!t) throw notFound('Voyage');
    return tripDetail(t);
  }
}
