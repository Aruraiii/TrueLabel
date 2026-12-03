// Feature F20: Watchlist, Scan History, and Change Alerts DTOs
import {
  IsOptional,
  IsString,
  IsInt,
  Min,
  Max,
  IsIn,
  IsBoolean,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

const toOptionalPositiveInt = (defaultVal: number, maxVal: number) =>
  ({ value }: { value: any }) => {
    if (value === '' || value === null || value === undefined) return defaultVal;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 1) return defaultVal;
    return Math.min(maxVal, Math.floor(n));
  };

const toBooleanFlag = ({ value }: { value: any }): boolean => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === 'true' || normalized === 'on' || normalized === '1';
  }
  return Boolean(value);
};

export class SearchWatchlistDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsIn(['all', 'active', 'muted'])
  muted?: 'all' | 'active' | 'muted' = 'all';

  @IsOptional()
  @Transform(toOptionalPositiveInt(1, 1000))
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Transform(toOptionalPositiveInt(10, 50))
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 10;
}

export class SearchHistoryDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsIn(['all', 'product_view', 'barcode_lookup', 'batch_check'])
  checkType?: 'all' | 'product_view' | 'barcode_lookup' | 'batch_check' = 'all';

  @IsOptional()
  @IsIn(['all', 'safe', 'caution', 'critical_allergen', 'banned', 'not_found'])
  resultStatus?:
    | 'all'
    | 'safe'
    | 'caution'
    | 'critical_allergen'
    | 'banned'
    | 'not_found' = 'all';

  @IsOptional()
  @Transform(toOptionalPositiveInt(1, 1000))
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Transform(toOptionalPositiveInt(12, 50))
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 12;
}

export class SearchNotificationsDto {
  @IsOptional()
  @IsIn(['all', 'unread', 'read'])
  filter?: 'all' | 'unread' | 'read' = 'all';

  @IsOptional()
  @IsIn([
    'all',
    'score_change',
    'label_change',
    'recall_alert',
    'cert_expiry',
    'product_status',
    'weekly_digest',
  ])
  type?:
    | 'all'
    | 'score_change'
    | 'label_change'
    | 'recall_alert'
    | 'cert_expiry'
    | 'product_status'
    | 'weekly_digest' = 'all';

  @IsOptional()
  @Transform(toOptionalPositiveInt(1, 1000))
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Transform(toOptionalPositiveInt(12, 50))
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 12;
}

export class ToggleWatchlistDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productId: number;

  @IsOptional()
  @IsString()
  redirectTo?: string;
}

export class UpdateWatchPrefsDto {
  @IsOptional()
  @Transform(toBooleanFlag)
  @IsBoolean()
  notifyScoreChange?: boolean;

  @IsOptional()
  @Transform(toBooleanFlag)
  @IsBoolean()
  notifyLabelChange?: boolean;

  @IsOptional()
  @Transform(toBooleanFlag)
  @IsBoolean()
  notifyRecall?: boolean;

  @IsOptional()
  @Transform(toBooleanFlag)
  @IsBoolean()
  notifyCertExpiry?: boolean;
}
