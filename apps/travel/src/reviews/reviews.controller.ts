import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentUser, decodeCursor, notFound, page, PaginationQuery, type AuthUser } from '@triply/common';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service.js';

export class CreateReviewDto {
  @IsInt() @Min(1) @Max(5) rating: number;
  @IsOptional() @IsString() @MaxLength(5000) comment?: string;
}

const out = (r: { id: string; userId: string; rating: number; comment: string | null; createdAt: Date }) => ({
  id: r.id,
  userId: r.userId,
  rating: r.rating,
  comment: r.comment,
  createdAt: r.createdAt,
});

@Controller()
export class ReviewsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Avis publiés seulement ; `averageRating` porte sur tous les avis publiés. */
  @Get('activities/:id/reviews')
  async list(@Param('id', ParseUUIDPipe) activityId: string, @Query() q: PaginationQuery) {
    if (!(await this.prisma.activity.count({ where: { id: activityId } }))) throw notFound('Activité');
    const cursor = decodeCursor<{ id: string }>(q.cursor);
    const where = { activityId, status: 'published' };
    const [rows, avg] = await Promise.all([
      this.prisma.review.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: q.limit + 1,
        ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
      }),
      this.prisma.review.aggregate({ where, _avg: { rating: true } }),
    ]);
    const { items, nextCursor } = page(rows, q.limit, (r) => ({ id: r.id }));
    const average = avg._avg.rating;
    return {
      reviews: items.map(out),
      averageRating: average == null ? null : Math.round(average * 10) / 10,
      nextCursor,
    };
  }

  /** Un avis par utilisateur et par activité : republier remplace l'avis précédent. */
  @Post('activities/:id/reviews')
  async create(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) activityId: string,
    @Body() dto: CreateReviewDto,
  ) {
    if (!(await this.prisma.activity.count({ where: { id: activityId } }))) throw notFound('Activité');
    const r = await this.prisma.review.upsert({
      where: { activityId_userId: { activityId, userId: user.id } },
      create: { activityId, userId: user.id, rating: dto.rating, comment: dto.comment },
      update: { rating: dto.rating, comment: dto.comment ?? null, status: 'published' },
    });
    return out(r);
  }

  @Delete('reviews/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const { count } = await this.prisma.review.deleteMany({ where: { id, userId: user.id } });
    if (!count) throw notFound('Avis');
  }
}
