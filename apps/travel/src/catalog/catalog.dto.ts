import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { PaginationQuery } from '@triply/common';

export class DestinationsQuery extends PaginationQuery {
  /** id de la ville */
  @IsOptional()
  @IsUUID()
  city?: string;

  /** code ISO 3166-1 alpha-2 du pays (FR, IT...) */
  @IsOptional()
  @IsString()
  @Length(2, 2)
  country?: string;

  /** recherche partielle sur le nom (index pg_trgm) */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class ActivitiesQuery extends PaginationQuery {
  @IsOptional()
  @IsString()
  @MaxLength(50)
  category?: string;

  /** true : seulement les activités recommandées pour le type voyageur de l'appelant */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  recommended?: boolean;
}
