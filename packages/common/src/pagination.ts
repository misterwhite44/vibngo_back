import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { unprocessable } from './problem.js';

/** `?limit=` (défaut 20, max 100) et `?cursor=` (conventions.md). */
export class PaginationQuery {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20, description: 'Taille de la page' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;

  @ApiPropertyOptional({ description: 'Valeur de `nextCursor` renvoyée par la page précédente' })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;
}

/** Curseur opaque : la clé de tri du dernier élément renvoyé, encodée en base64url. */
export const encodeCursor = (value: Record<string, string | number>) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

export function decodeCursor<T extends Record<string, string | number>>(cursor?: string): T | undefined {
  if (!cursor) return undefined;
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof value === 'object' && value !== null) return value as T;
  } catch {
    // traité plus bas
  }
  throw unprocessable('invalid_cursor', 'Curseur de pagination invalide');
}

/**
 * Coupe une page lue avec `take: limit + 1` : s'il reste un élément, il y a une suite.
 */
export function page<T>(rows: T[], limit: number, cursorOf: (last: T) => Record<string, string | number>) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? encodeCursor(cursorOf(items[items.length - 1])) : undefined;
  return { items, nextCursor };
}
