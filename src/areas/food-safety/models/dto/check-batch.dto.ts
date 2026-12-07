// Feature F07: Batch, manufacturing date, and expiry checker
import { IsNotEmpty, IsOptional, IsString, MaxLength, IsInt, Min } from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class CheckBatchDto {
  @IsNotEmpty({ message: 'Batch code is required' })
  @IsString()
  @MaxLength(80, { message: 'Batch code must be 80 characters or fewer' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  batchCode: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  productBarcode?: string;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : value))
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  manufacturingDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  expiryDate?: string;
}
