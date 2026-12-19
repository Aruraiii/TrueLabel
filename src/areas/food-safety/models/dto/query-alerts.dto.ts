// Feature F08: Food recall and safety alerts
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Transform, Type } from 'class-transformer';

export type AlertFilterStatus = 'all' | 'open' | 'closed';
export type AlertFilterSeverity = 'all' | 'critical' | 'warning' | 'info';
export type AlertFilterType = 'all' | 'recall' | 'advisory';

export class QueryAlertsDto {
  @IsOptional()
  @IsString()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  q?: string;

  @IsOptional()
  @IsIn(['all', 'open', 'closed'])
  status?: AlertFilterStatus;

  @IsOptional()
  @IsIn(['all', 'critical', 'warning', 'info'])
  severity?: AlertFilterSeverity;

  @IsOptional()
  @IsIn(['all', 'recall', 'advisory'])
  alertType?: AlertFilterType;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : value))
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productId?: number;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : value))
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : value))
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}
