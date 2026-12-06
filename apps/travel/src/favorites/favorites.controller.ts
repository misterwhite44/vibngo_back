import { ApiTags } from '@nestjs/swagger';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentUser, decodeCursor, notFound, page, unprocessable, type AuthUser } from '@triply/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateFavoriteDto, FavoritesQuery } from './favorites.dto.js';

const out = (f: { id: string; targetType: string; targetId: string; status: string; createdAt: Date }) => ({
  id: f.id,
  targetType: f.targetType,
  targetId: f.targetId,
  status: f.status,
  createdAt: f.createdAt,
});

@ApiTags('favorites')
@Controller('favorites')
export class FavoritesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query() q: FavoritesQuery) {
    const cursor = decodeCursor<{ id: string }>(q.cursor);
    const rows = await this.prisma.favorite.findMany({
      where: { userId: user.id, targetType: q.targetType, status: q.status },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
    });
    const { items, nextCursor } = page(rows, q.limit, (f) => ({ id: f.id }));
    return { favorites: items.map(out), nextCursor };
  }

  /** Ajoute ou met à jour (un favori par cible et par utilisateur). */
  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateFavoriteDto) {
    // Cible polymorphe sans clé étrangère : on vérifie ici qu'elle existe
    const exists =
      dto.targetType === 'destination'
        ? await this.prisma.destination.count({ where: { id: dto.targetId } })
        : dto.targetType === 'activity'
          ? await this.prisma.activity.count({ where: { id: dto.targetId } })
          : await this.prisma.city.count({ where: { id: dto.targetId } });
    if (!exists) throw unprocessable('unknown_target', `${dto.targetType} introuvable`);

    const status = dto.status ?? 'favorite';
    const f = await this.prisma.favorite.upsert({
      where: {
        userId_targetType_targetId: { userId: user.id, targetType: dto.targetType, targetId: dto.targetId },
      },
      create: { userId: user.id, targetType: dto.targetType, targetId: dto.targetId, status },
      update: { status },
    });
    return out(f);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { count } = await this.prisma.favorite.deleteMany({ where: { id, userId: user.id } });
    if (!count) throw notFound('Favori');
  }
}
