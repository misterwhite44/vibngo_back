import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class UpdateMeDto {
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  /** E.164 conseillé ; `null` efface le numéro */
  @IsOptional()
  @Matches(/^\+?[0-9 .()-]{6,20}$/, { message: 'phone doit être un numéro de téléphone' })
  phone?: string | null;
}

export class AnswerDto {
  @IsUUID()
  questionId: string;

  @IsInt()
  @Min(1)
  @Max(5)
  value: number;
}

export class SubmitQuestionnaireDto {
  @ValidateNested({ each: true })
  @Type(() => AnswerDto)
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  answers: AnswerDto[];
}

export class UpdateSettingsDto {
  @IsOptional() @IsBoolean() notificationsEnabled?: boolean;
  @IsOptional() @IsBoolean() geolocationEnabled?: boolean;
  @IsOptional() @IsBoolean() communityVisible?: boolean;
  @IsOptional() @IsIn(['standard', 'strict']) privacyLevel?: 'standard' | 'strict';
  @IsOptional() @IsBoolean() offlineModeEnabled?: boolean;
}
