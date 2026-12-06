import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, IsUrl, IsUUID, MaxLength, Min } from 'class-validator';

export class CreateJournalEntryDto {
  @IsOptional() @IsUUID() stepId?: string;
  @IsOptional() @IsInt() @Min(1) dayIndex?: number;
  @IsOptional() @IsString() @MaxLength(10_000) text?: string;
  @IsOptional() @IsString() @MaxLength(30) summaryWord?: string;

  /** URL déjà téléversées (le stockage des fichiers est hors de ce service) */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsUrl({ require_protocol: true }, { each: true })
  photoUrls?: string[];
}
