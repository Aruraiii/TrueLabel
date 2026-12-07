// Feature F07: Batch, manufacturing date, and expiry checker
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  IsInt,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class CreateFoodBatchDto {
  @Type(() => Number)
  @IsInt({ message: 'Select a catalog food product for this batch' })
  @Min(1, { message: 'Select a valid catalog food product' })
  productId: number;

  @IsNotEmpty({ message: 'Batch code is required' })
  @IsString()
  @MaxLength(80, { message: 'Batch code must be 80 characters or fewer' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  batchCode: string;

  @IsNotEmpty({ message: 'Manufacturing date is required' })
  @IsString()
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  manufacturingDate: string;

  @IsNotEmpty({ message: 'Expiry date is required' })
  @IsString()
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  expiryDate: string;

  @IsOptional()
  @IsString()
  @MaxLength(180)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  facilityLocation?: string;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : value))
  @Type(() => Number)
  @IsInt({ message: 'Batch quantity must be a whole number' })
  @Min(1, { message: 'Batch quantity must be at least 1 unit' })
  quantityUnits?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || undefined : value))
  notes?: string;
}
