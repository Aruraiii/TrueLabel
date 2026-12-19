import { IsIn, IsOptional, IsString, MinLength, MaxLength } from 'class-validator';

export class CreateReportDto {
  @IsIn(['counterfeit', 'spoiled', 'contaminated', 'damaged', 'mislabelled'])
  category: 'counterfeit' | 'spoiled' | 'contaminated' | 'damaged' | 'mislabelled';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  batchCode?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  purchasePlace: string;

  @IsString()
  @MinLength(20)
  @MaxLength(2000)
  description: string;
}

export class UpdateReportStatusDto {
  @IsIn(['investigating', 'confirmed', 'resolved', 'dismissed'])
  status: 'investigating' | 'confirmed' | 'resolved' | 'dismissed';

  @IsOptional()
  @IsString()
  @MaxLength(10)
  inspectorId?: string;

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  note: string;
}
