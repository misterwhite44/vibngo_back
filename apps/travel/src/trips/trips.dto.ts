import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQuery } from '@triply/common';

export const TRIP_STATUSES = ['draft', 'generated', 'active', 'completed', 'archived'] as const;
export const STEP_TYPES = ['activity', 'transport', 'accommodation', 'meal'] as const;
export const STEP_STATUSES = ['planned', 'confirmed', 'modified', 'skipped'] as const;
export const TRANSPORT_MODES = ['plane', 'train', 'car', 'bus', 'boat', 'bike', 'walk'] as const;
export const LEGS = ['outbound', 'return', 'intra'] as const;
export const BOOKING_CATEGORIES = ['flight', 'train', 'accommodation', 'activity'] as const;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class TripsQuery extends PaginationQuery {
  @IsOptional()
  @IsIn(TRIP_STATUSES)
  status?: (typeof TRIP_STATUSES)[number];
}

export class UpdateTripDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @Matches(DATE_ONLY, { message: 'startDate doit être au format YYYY-MM-DD' }) startDate?: string;
  @IsOptional() @Matches(DATE_ONLY, { message: 'endDate doit être au format YYYY-MM-DD' }) endDate?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) budget?: number;
  @IsOptional() @IsIn(TRIP_STATUSES) status?: (typeof TRIP_STATUSES)[number];
}

export class UpdateStepDto {
  @IsOptional() @IsUUID() activityId?: string;
  @IsOptional() @IsISO8601() startTime?: string;
  @IsOptional() @IsISO8601() endTime?: string;
  @IsOptional() @IsIn(STEP_STATUSES) status?: (typeof STEP_STATUSES)[number];
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class CreateBookingDto {
  @IsIn(BOOKING_CATEGORIES) category: (typeof BOOKING_CATEGORIES)[number];
  @IsOptional() @IsString() @MaxLength(100) provider?: string;
  @IsOptional() @IsString() @MaxLength(100) referenceCode?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) bookingUrl?: string;
  @IsOptional() @IsISO8601() reminderAt?: string;
  @IsOptional() @IsUUID() stepId?: string;
}

// ---------- Création d'un voyage par IA (route interne, à la confirmation) ----------

export class NewStepDto {
  @IsInt() @Min(1) sequence: number;
  @IsIn(STEP_TYPES) type: (typeof STEP_TYPES)[number];
  @IsOptional() @IsUUID() activityId?: string;
  @IsOptional() @IsISO8601() startTime?: string;
  @IsOptional() @IsISO8601() endTime?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class NewDayDto {
  @IsInt() @Min(1) dayIndex: number;
  @Matches(DATE_ONLY) date: string;

  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => NewStepDto)
  steps: NewStepDto[];
}

export class NewTransportDto {
  @IsIn(LEGS) leg: (typeof LEGS)[number];
  @IsIn(TRANSPORT_MODES) mode: (typeof TRANSPORT_MODES)[number];
  @IsOptional() @IsUUID() fromCityId?: string;
  @IsOptional() @IsUUID() toCityId?: string;
  @IsOptional() @IsISO8601() departsAt?: string;
  @IsOptional() @IsISO8601() arrivesAt?: string;
  @IsOptional() @IsNumber() @Min(0) distanceKm?: number;
  @IsOptional() @IsInt() @Min(0) durationMin?: number;
}

export class CreateTripDto {
  /** Propriétaire (identifiant Identity) */
  @IsUUID() userId: string;
  /** Clé de la proposition confirmée : clé d'idempotence */
  @IsString() @MaxLength(200) proposalId: string;
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsUUID() originCityId?: string;
  @IsUUID() destinationCityId: string;
  @Matches(DATE_ONLY) startDate: string;
  @Matches(DATE_ONLY) endDate: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) budget?: number;
  @IsOptional() @IsIn(TRANSPORT_MODES) transportMode?: (typeof TRANSPORT_MODES)[number];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  travelersUserIds?: string[];

  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => NewDayDto)
  days: NewDayDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => NewTransportDto)
  transports?: NewTransportDto[];
}
