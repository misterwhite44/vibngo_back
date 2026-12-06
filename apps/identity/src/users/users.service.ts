import { Injectable } from '@nestjs/common';
import { conflict, EventStreams, InjectRedisCore, notFound, unprocessable, type UserDeletedEvent } from '@triply/common';
import { Redis } from 'ioredis';
import { SessionsService } from '../auth/sessions.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AnswerDto, UpdateMeDto, UpdateSettingsDto } from './users.dto.js';
import { axisScores, dominantType } from './profile-scoring.js';

const ME_SELECT = { id: true, email: true, phone: true, status: true, createdAt: true } as const;
const SETTINGS_SELECT = {
  notificationsEnabled: true,
  geolocationEnabled: true,
  communityVisible: true,
  privacyLevel: true,
  offlineModeEnabled: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    @InjectRedisCore() private readonly redis: Redis,
  ) {}

  async me(userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, status: { not: 'deleted' } },
      select: ME_SELECT,
    });
    if (!user) throw notFound('Utilisateur');
    return user;
  }

  async updateMe(userId: string, dto: UpdateMeDto) {
    await this.me(userId);
    if (dto.email) {
      const taken = await this.prisma.user.findFirst({
        where: { email: { equals: dto.email, mode: 'insensitive' }, id: { not: userId } },
        select: { id: true },
      });
      if (taken) throw conflict('email_taken', 'Un compte existe déjà avec cet email');
    }
    return this.prisma.user.update({
      where: { id: userId },
      data: { email: dto.email?.trim(), phone: dto.phone },
      select: ME_SELECT,
    });
  }

  /**
   * Pas de DELETE SQL (mcd-mld.md) : compte marqué supprimé et anonymisé, sessions fermées,
   * puis `user.deleted` publié pour que chaque microservice purge ses propres données.
   */
  async deleteMe(userId: string) {
    await this.me(userId);
    const deletedAt = new Date();
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        status: 'deleted',
        deletedAt,
        email: `deleted+${userId}@deleted.invalid`,
        phone: null,
        passwordHash: '!',
      },
    });
    await this.sessions.closeAll(userId);
    const event: UserDeletedEvent = { userId, deletedAt: deletedAt.toISOString() };
    await this.redis.xadd(EventStreams.userDeleted, '*', 'payload', JSON.stringify(event));
  }

  async questionnaire() {
    const questions = await this.prisma.questionnaireQuestion.findMany({
      where: { isActive: true },
      orderBy: { position: 'asc' },
      select: { id: true, code: true, label: true, axisCode: true, position: true },
    });
    return {
      questions: questions.map(({ axisCode, ...q }) => ({ ...q, axis: axisCode })),
    };
  }

  async submitQuestionnaire(userId: string, answers: AnswerDto[]) {
    await this.me(userId);
    const questions = await this.prisma.questionnaireQuestion.findMany({ where: { isActive: true } });
    const byId = new Map(questions.map((q) => [q.id, q]));

    const unknown = answers.filter((a) => !byId.has(a.questionId)).map((a) => a.questionId);
    if (unknown.length) {
      throw unprocessable('unknown_question', 'Question inconnue ou désactivée', { questionIds: unknown });
    }
    if (new Set(answers.map((a) => a.questionId)).size !== answers.length) {
      throw unprocessable('duplicate_answer', 'Une question a reçu plusieurs réponses');
    }

    const previous = await this.prisma.questionnaireAnswer.findMany({
      where: { userId, questionId: { in: questions.map((q) => q.id) } },
    });
    const merged = new Map(previous.map((a) => [a.questionId, a.value]));
    for (const a of answers) merged.set(a.questionId, a.value);
    const missing = questions.filter((q) => !merged.has(q.id)).map((q) => q.id);
    if (missing.length) {
      throw unprocessable('questionnaire_incomplete', 'Toutes les questions doivent avoir une réponse', {
        questionIds: missing,
      });
    }

    const [axes, types] = await Promise.all([
      this.prisma.profileAxis.findMany({ orderBy: { position: 'asc' } }),
      this.prisma.travelerType.findMany({ where: { isActive: true }, select: { code: true } }),
    ]);
    if (!types.length) throw unprocessable('no_traveler_type', 'Aucun type voyageur actif (seed manquant)');

    const scores = axisScores(
      [...merged].map(([questionId, value]) => {
        const q = byId.get(questionId)!;
        return { axisCode: q.axisCode, value, weight: q.weight.toNumber(), reverseScored: q.reverseScored };
      }),
      axes.map((a) => a.code),
    );
    const dominant = dominantType(
      scores,
      types.map((t) => t.code),
    );
    const now = new Date();

    await this.prisma.$transaction(async (tx) => {
      for (const a of answers) {
        await tx.questionnaireAnswer.upsert({
          where: { userId_questionId: { userId, questionId: a.questionId } },
          create: { userId, questionId: a.questionId, value: a.value, answeredAt: now },
          update: { value: a.value, answeredAt: now },
        });
      }
      await tx.travelerProfile.upsert({
        where: { userId },
        create: { userId, dominantTypeCode: dominant, computedAt: now },
        update: { dominantTypeCode: dominant, computedAt: now },
      });
      await tx.travelerProfileScore.deleteMany({ where: { userId } });
      await tx.travelerProfileScore.createMany({
        data: Object.entries(scores).map(([axisCode, score]) => ({ userId, axisCode, score })),
      });
    });
    return this.type(userId);
  }

  async type(userId: string) {
    const profile = await this.prisma.travelerProfile.findUnique({
      where: { userId },
      include: { scores: true },
    });
    if (!profile) throw notFound('Profil voyageur (questionnaire non rempli)');
    return {
      dominantType: profile.dominantTypeCode,
      scores: Object.fromEntries(profile.scores.map((s) => [s.axisCode, s.score.toNumber()])),
      computedAt: profile.computedAt,
    };
  }

  async settings(userId: string) {
    await this.me(userId);
    return this.prisma.settings.upsert({
      where: { userId },
      create: { userId },
      update: {},
      select: SETTINGS_SELECT,
    });
  }

  async updateSettings(userId: string, dto: UpdateSettingsDto) {
    await this.me(userId);
    return this.prisma.settings.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
      select: SETTINGS_SELECT,
    });
  }
}
