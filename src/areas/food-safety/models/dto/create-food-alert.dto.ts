// Feature F08: Food recall and safety alerts
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { FoodAlertSeverity, FoodAlertType } from '../food-alert.entity';

export const VALID_ALERT_TYPES: FoodAlertType[] = ['recall', 'advisory'];
export const VALID_ALERT_SEVERITIES: FoodAlertSeverity[] = ['critical', 'warning', 'info'];

export class CreateFoodAlertDto {
  @Type(() => Number)
  @IsInt({ message: 'Select a valid catalog food product' })
  @Min(1, { message: 'Select a valid catalog food product' })
  productId: number;

  @IsNotEmpty({ message: 'Alert type is required' })
  @IsIn(VALID_ALERT_TYPES, { message: 'Alert type must be recall or advisory' })
  alertType: FoodAlertType;

  @IsNotEmpty({ message: 'Severity level is required' })
  @IsIn(VALID_ALERT_SEVERITIES, { message: 'Severity must be critical, warning, or info' })
  severity: FoodAlertSeverity;

  @IsNotEmpty({ message: 'Alert headline is required' })
  @IsString()
  @MinLength(5, { message: 'Headline must be at least 5 characters' })
  @MaxLength(200, { message: 'Headline must be 200 characters or fewer' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  title: string;

  @IsNotEmpty({ message: 'Safety reason is required' })
  @IsString()
  @MinLength(10, { message: 'Provide a clear reason of at least 10 characters' })
  @MaxLength(2000, { message: 'Reason must be 2000 characters or fewer' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  batchCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1500)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  guidance?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  affectedStartDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  affectedEndDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  sourceReportRef?: string;
}
