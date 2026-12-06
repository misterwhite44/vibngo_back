import { Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { CurrentUser, decodeCursor, notFound, page, PaginationQuery, type AuthUser } from '@triply/common';
import { PrismaService } from '../prisma/prisma.service.js';

/** Notifications (Bonus). Seule la lecture est exposée : l'envoi est un job. */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() user: AuthUser, @Query() q: PaginationQuery) {
    const cursor = decodeCursor<{ id: string }>(q.cursor);
    const rows = await this.prisma.notification.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
    });
    const { items, nextCursor } = page(rows, q.limit, (n) => ({ id: n.id }));
    return {
      notifications: items.map((n) => ({
        id: n.id,
        type: n.type,
        message: n.message,
        read: n.readAt !== null,
        createdAt: n.createdAt,
      })),
      nextCursor,
    };
  }

  @Patch(':id/read')
  async read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    if (!count) {
      const exists = await this.prisma.notification.count({ where: { id, userId: user.id } });
      if (!exists) throw notFound('Notification');
    }
    return { id, read: true };
  }
}
