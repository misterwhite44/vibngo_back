import { Injectable } from '@nestjs/common';
import { decodeCursor, notFound, page, toNumber } from '@triply/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ActivitiesQuery, DestinationsQuery } from './catalog.dto.js';
import { IdentityClient } from './identity.client.js';

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityClient,
  ) {}

  async destinations(q: DestinationsQuery) {
    const where: Prisma.DestinationWhereInput = {
      ...(q.city ? { cityId: q.city } : {}),
      ...(q.country ? { city: { country: { code: q.country.toUpperCase() } } } : {}),
      ...(q.search ? { name: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const cursor = decodeCursor<{ id: string }>(q.cursor);
    const rows = await this.prisma.destination.findMany({
      where,
      orderBy: [{ popularityScore: 'desc' }, { id: 'asc' }],
      take: q.limit + 1,
      ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
      select: { id: true, name: true, cityId: true, coverImageUrl: true, popularityScore: true },
    });
    const { items, nextCursor } = page(rows, q.limit, (d) => ({ id: d.id }));
    return {
      destinations: items.map((d) => ({ ...d, popularityScore: d.popularityScore.toNumber() })),
      nextCursor,
    };
  }

  async destination(id: string) {
    const d = await this.prisma.destination.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        description: true,
        coverImageUrl: true,
        city: { select: { id: true, name: true, countryId: true } },
      },
    });
    if (!d) throw notFound('Destination');
    return d;
  }

  async activitiesOf(destinationId: string, q: ActivitiesQuery, userId: string) {
    if (!(await this.prisma.destination.count({ where: { id: destinationId } }))) throw notFound('Destination');

    let recommendedFor: string | null = null;
    if (q.recommended) {
      recommendedFor = await this.identity.dominantType(userId);
      // Pas encore de profil : aucune recommandation possible
      if (!recommendedFor) return { activities: [] };
    }

    const cursor = decodeCursor<{ id: string }>(q.cursor);
    const rows = await this.prisma.activity.findMany({
      where: {
        destinationId,
        ...(q.category ? { categoryCode: q.category } : {}),
        ...(recommendedFor ? { recommendedProfiles: { some: { travelerTypeCode: recommendedFor } } } : {}),
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: q.limit + 1,
      ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
      select: {
        id: true,
        name: true,
        categoryCode: true,
        priceRange: true,
        recommendedProfiles: { select: { travelerTypeCode: true } },
      },
    });
    const { items, nextCursor } = page(rows, q.limit, (a) => ({ id: a.id }));
    return {
      activities: items.map((a) => ({
        id: a.id,
        name: a.name,
        category: a.categoryCode,
        priceRange: a.priceRange,
        recommendedProfiles: a.recommendedProfiles.map((p) => p.travelerTypeCode),
      })),
      nextCursor,
    };
  }

  async activity(id: string) {
    const a = await this.prisma.activity.findUnique({
      where: { id },
      include: { media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] } },
    });
    if (!a) throw notFound('Activité');
    const avg = await this.prisma.review.aggregate({
      where: { activityId: id, status: 'published' },
      _avg: { rating: true },
    });
    return {
      id: a.id,
      name: a.name,
      description: a.description,
      address: a.address,
      priceRange: a.priceRange,
      openingHours: a.openingHours,
      contactPhone: a.contactPhone,
      contactWebsite: a.contactWebsite,
      bookingUrl: a.bookingUrl,
      latitude: toNumber(a.latitude),
      longitude: toNumber(a.longitude),
      media: a.media.map((m) => ({ url: m.url, origin: m.origin })),
      averageRating: avg._avg.rating == null ? null : Math.round(avg._avg.rating * 10) / 10,
    };
  }
}
