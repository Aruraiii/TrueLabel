// Feature F07: Batch, manufacturing date, and expiry checker
import { IsNotEmpty, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { BatchFlagStatus } from '../food-batch.entity';

export const VALID_BATCH_FLAG_STATUSES: BatchFlagStatus[] = [
  'active',
  'recalled',
  'suspicious',
];

export class UpdateBatchFlagDto {
  @IsNotEmpty({ message: 'Flag status is required' })
  @IsIn(VALID_BATCH_FLAG_STATUSES, {
    message: 'Flag status must be active, recalled, or suspicious',
  })
  flaggedStatus: BatchFlagStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  flagReason?: string;
}
