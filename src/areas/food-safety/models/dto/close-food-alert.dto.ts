// Feature F08: Food recall and safety alerts
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class CloseFoodAlertDto {
  @IsNotEmpty({ message: 'A closure note is required to retain the audit trail' })
  @IsString()
  @MinLength(5, { message: 'Closure note must be at least 5 characters' })
  @MaxLength(1000, { message: 'Closure note must be 1000 characters or fewer' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  closureNote: string;
}
