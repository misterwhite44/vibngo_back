import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { CurrentUser, notFound, unprocessable, type AuthUser } from '@triply/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';
import { TripAccess } from '../trips/trip-access.js';
import { CreateJournalEntryDto } from './journal.dto.js';

const ENTRY_INCLUDE = {
  day: { select: { dayIndex: true } },
  photos: { orderBy: { position: 'asc' }, select: { url: true } },
} as const;

type EntryRow = {
  id: string;
  tripStepId: string | null;
  text: string | null;
  summaryWord: string | null;
  day: { dayIndex: number } | null;
  photos: { url: string }[];
};

const entryOut = (e: EntryRow) => ({
  id: e.id,
  dayIndex: e.day?.dayIndex ?? null,
  stepId: e.tripStepId,
  text: e.text,
  summaryWord: e.summaryWord,
  photos: e.photos.map((p) => p.url),
});

/** Carnet de voyage (Travel_history) : lisible et modifiable par tous les voyageurs. */
@Controller('trips/:id/journal')
export class JournalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: TripAccess,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) tripId: string) {
    await this.access.member(tripId, user.id);
    const entries = await this.prisma.journalEntry.findMany({
      where: { tripId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: ENTRY_INCLUDE,
    });
    return { entries: entries.map(entryOut) };
  }

  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) tripId: string,
    @Body() dto: CreateJournalEntryDto,
  ) {
    await this.access.member(tripId, user.id);
    if (!dto.text && !dto.summaryWord && !dto.photoUrls?.length) {
      throw unprocessable('empty_entry', 'Une entrée doit contenir un texte, un mot-résumé ou une photo');
    }

    let tripDayId: string | undefined;
    if (dto.stepId) {
      const step = await this.prisma.tripStep.findFirst({ where: { id: dto.stepId, day: { tripId } }, include: { day: true } });
      if (!step) throw notFound('Étape');
      if (dto.dayIndex !== undefined && dto.dayIndex !== step.day.dayIndex) {
        throw unprocessable('day_mismatch', "L'étape n'appartient pas à ce jour");
      }
      tripDayId = step.tripDayId;
    } else if (dto.dayIndex !== undefined) {
      const day = await this.prisma.tripDay.findUnique({ where: { tripId_dayIndex: { tripId, dayIndex: dto.dayIndex } } });
      if (!day) throw notFound('Jour');
      tripDayId = day.id;
    }

    const entry = await this.prisma.journalEntry.create({
      data: {
        tripId,
        tripDayId,
        tripStepId: dto.stepId,
        userId: user.id,
        text: dto.text,
        summaryWord: dto.summaryWord,
        photos: { create: (dto.photoUrls ?? []).map((url, position) => ({ url, position })) },
      },
      include: ENTRY_INCLUDE,
    });
    return entryOut(entry);
  }

  /**
   * Export PDF : la génération est asynchrone (Queue). Renvoie l'URL si un export terminé
   * existe, sinon demande un export et répond 202 avec son état.
   * Le worker qui produit le PDF n'existe pas encore : les demandes restent `pending`.
   */
  @Get('export')
  @HttpCode(200)
  async export(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) tripId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.access.member(tripId, user.id);
    const last = await this.prisma.journalExport.findFirst({
      where: { tripId, userId: user.id },
      orderBy: { requestedAt: 'desc' },
    });
    if (last?.status === 'done' && last.pdfUrl) return { pdfUrl: last.pdfUrl };

    const current =
      last && (last.status === 'pending' || last.status === 'processing')
        ? last
        : await this.prisma.journalExport.create({ data: { tripId, userId: user.id } });
    res.status(202);
    return { exportId: current.id, status: current.status, pdfUrl: null };
  }
}
