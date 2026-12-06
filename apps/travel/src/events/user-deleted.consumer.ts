import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { EventStreams, REDIS_CORE, type UserDeletedEvent } from '@triply/common';
import { Redis } from 'ioredis';
import { hostname } from 'node:os';
import { PrismaService } from '../prisma/prisma.service.js';

const GROUP = 'travel';

/**
 * Consomme `user.deleted` (émis par Identity) et purge les données de l'utilisateur dans le
 * schéma travel (liste des tables : mcd-mld.md, « Purge sur user.deleted »).
 * Groupe de consommateurs Redis : un message n'est acquitté qu'une fois la purge faite.
 */
@Injectable()
export class UserDeletedConsumer implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(UserDeletedConsumer.name);
  private readonly consumer = `${hostname()}-${process.pid}`;
  private running = false;
  private client?: Redis;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS_CORE) private readonly redis: Redis,
  ) {}

  async onApplicationBootstrap() {
    if (process.env.TRAVEL_EVENTS_DISABLED === 'true') return;
    // Connexion dédiée : XREADGROUP BLOCK occupe la connexion
    this.client = this.redis.duplicate({ enableOfflineQueue: true, maxRetriesPerRequest: null });
    try {
      await this.client.xgroup('CREATE', EventStreams.userDeleted, GROUP, '0', 'MKSTREAM');
    } catch (e) {
      if (!String(e).includes('BUSYGROUP')) throw e;
    }
    this.running = true;
    void this.loop();
  }

  async onApplicationShutdown() {
    this.running = false;
    this.client?.disconnect();
  }

  private async loop() {
    // D'abord les messages lus mais pas acquittés (crash pendant une purge), puis les nouveaux
    let pendingFirst = true;
    while (this.running) {
      try {
        const res = (await this.client!.xreadgroup(
          'GROUP', GROUP, this.consumer, 'COUNT', 10, 'BLOCK', 5000,
          'STREAMS', EventStreams.userDeleted, pendingFirst ? '0' : '>',
        )) as [string, [string, string[]][]][] | null;
        const messages = res?.[0]?.[1] ?? [];
        if (pendingFirst && messages.length === 0) pendingFirst = false;
        for (const [id, fields] of messages) await this.handle(id, fields);
      } catch (e) {
        if (!this.running) return;
        this.logger.error(`Lecture du stream impossible : ${e}`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  private async handle(id: string, fields: string[]) {
    const raw = fields[fields.indexOf('payload') + 1];
    const event = JSON.parse(raw) as UserDeletedEvent;
    await this.purge(event.userId);
    await this.client!.xack(EventStreams.userDeleted, GROUP, id);
    this.logger.log(`Données travel purgées pour l'utilisateur ${event.userId}`);
  }

  async purge(userId: string) {
    await this.prisma.$transaction([
      // Ses voyages (jours, étapes, trajets, réservations, carnet, exports en cascade)
      this.prisma.trip.deleteMany({ where: { userId } }),
      // Sa participation aux voyages des autres, et ce qu'il y a écrit
      this.prisma.tripTraveler.deleteMany({ where: { userId } }),
      this.prisma.journalEntry.deleteMany({ where: { userId } }),
      this.prisma.journalExport.deleteMany({ where: { userId } }),
      this.prisma.favorite.deleteMany({ where: { userId } }),
      this.prisma.review.deleteMany({ where: { userId } }),
      this.prisma.activityMedia.deleteMany({ where: { userId } }),
    ]);
  }
}
