// Feature N4: DTO Contracts for Overall Diet Plan Generator
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { DietGoalType } from '../diet-template.entity';

const toOptionalInt = ({ value }: { value: any }) => {
  if (value === '' || value === null || value === undefined) return undefined;
  const parsed = parseInt(String(value), 10);
  return Number.isNaN(parsed) ? value : parsed;
};

export class GenerateDietPlanDto {
  @IsIn(['weight_loss', 'maintenance', 'muscle_gain'])
  goal: DietGoalType;

  @IsOptional()
  @Transform(toOptionalInt)
  @IsInt()
  @Min(1)
  templateId?: number;

  @IsOptional()
  @Transform(toOptionalInt)
  @IsInt()
  @Min(-2000)
  @Max(2000)
  customCalorieAdjustment?: number;

  @IsOptional()
  @IsString()
  startDate?: string;
}

export class SwapDietMealDto {
  @Transform(({ value }) => parseInt(String(value), 10))
  @IsInt()
  @Min(1)
  newProductId: number;
}

export class QueryDietPlansDto {
  @IsOptional()
  @Transform(toOptionalInt)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Transform(toOptionalInt)
  @IsInt()
  @Min(1)
  @Max(24)
  limit?: number;

  @IsOptional()
  @IsIn(['all', 'active', 'archived'])
  status?: 'all' | 'active' | 'archived';
}
