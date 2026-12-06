import { PaginationQuery } from '@triply/common';
import { IsIn, IsOptional, IsUUID } from 'class-validator';

const TARGET_TYPES = ['destination', 'activity', 'city'] as const;
const STATUSES = ['favorite', 'considered'] as const;

export class CreateFavoriteDto {
  @IsIn(TARGET_TYPES) targetType: (typeof TARGET_TYPES)[number];
  @IsUUID() targetId: string;
  @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
}

export class FavoritesQuery extends PaginationQuery {
  @IsOptional() @IsIn(TARGET_TYPES) targetType?: (typeof TARGET_TYPES)[number];
  @IsOptional() @IsIn(STATUSES) status?: (typeof STATUSES)[number];
}
