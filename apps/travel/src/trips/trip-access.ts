import { Injectable } from '@nestjs/common';
import { forbidden, notFound } from '@triply/common';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Un voyage est visible de ses voyageurs (propriétaire + invités, `trip_travelers`).
 * Pour tout autre utilisateur, il n'existe pas : 404, jamais 403 (conventions.md).
 * Seul le propriétaire modifie ou supprime le voyage lui-même.
 */
@Injectable()
export class TripAccess {
  constructor(private readonly prisma: PrismaService) {}

  async member(tripId: string, userId: string): Promise<'owner' | 'guest'> {
    const t = await this.prisma.tripTraveler.findUnique({
      where: { tripId_userId: { tripId, userId } },
      select: { role: true },
    });
    if (!t) throw notFound('Voyage');
    return t.role as 'owner' | 'guest';
  }

  async owner(tripId: string, userId: string): Promise<void> {
    if ((await this.member(tripId, userId)) !== 'owner') {
      throw forbidden('not_trip_owner', 'Seul le propriétaire du voyage peut faire cela');
    }
  }
}
