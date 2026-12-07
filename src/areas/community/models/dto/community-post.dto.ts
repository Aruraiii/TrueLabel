import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Feature N5: Validated DTOs for community posts, replies, reactions, flags, and moderation
export class CreatePostDto {
  @IsIn(['experience', 'question'], {
    message: 'Choose either Food experience or Ask an expert',
  })
  kind: 'experience' | 'question';

  @Transform(trimString)
  @IsString({ message: 'Title is required' })
  @MinLength(3, { message: 'Title must be at least 3 characters' })
  @MaxLength(150, { message: 'Title cannot exceed 150 characters' })
  title: string;

  @Transform(trimString)
  @IsString({ message: 'Description is required' })
  @MinLength(10, { message: 'Description must be at least 10 characters' })
  @MaxLength(3000, { message: 'Description cannot exceed 3000 characters' })
  body: string;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(300, { message: 'Tags cannot exceed 300 characters' })
  tags?: string;

  @IsOptional()
  @Transform(({ value }) =>
    value === '' || value === null || value === undefined ? undefined : String(value).trim(),
  )
  @IsNumberString({ no_symbols: true }, { message: 'Choose a valid catalog food' })
  productId?: string;
}

export class CreateCommentDto {
  @Transform(trimString)
  @IsString({ message: 'Reply text is required' })
  @MinLength(1, { message: 'Reply text cannot be empty' })
  @MaxLength(1500, { message: 'Reply cannot exceed 1500 characters' })
  body: string;

  @IsOptional()
  @Transform(({ value }) =>
    value === '' || value === null || value === undefined ? undefined : Number(value),
  )
  @IsInt({ message: 'Invalid parent comment' })
  @Min(1, { message: 'Invalid parent comment' })
  parentCommentId?: number;
}

export class ReactPostDto {
  @IsIn(['add', 'remove'], { message: 'Invalid reaction action' })
  action: 'add' | 'remove';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  returnTo?: string;
}

export class FlagContentDto {
  @IsOptional()
  @Transform(({ value }) =>
    value === '' || value === null || value === undefined ? 0 : Number(value),
  )
  @IsInt({ message: 'Invalid comment reference' })
  @Min(0, { message: 'Invalid comment reference' })
  commentKey?: number = 0;

  @Transform(trimString)
  @IsString({ message: 'Please explain why you are reporting this content' })
  @MinLength(5, { message: 'Report reason must be at least 5 characters' })
  @MaxLength(500, { message: 'Report reason cannot exceed 500 characters' })
  reason: string;
}

export class ModerateContentDto {
  @IsIn(['hide', 'restore', 'dismiss'], {
    message: 'Choose hide, restore, or dismiss',
  })
  action: 'hide' | 'restore' | 'dismiss';

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(300)
  note?: string;
}
