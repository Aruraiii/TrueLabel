import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { BlogPostStatus, BlogPostType } from '../blog-post.entity';

export class CreateBlogPostDto {
  @IsNotEmpty({ message: 'Title is required' })
  @IsString()
  @MaxLength(200)
  title: string;

  @IsNotEmpty({ message: 'Summary is required' })
  @IsString()
  @MaxLength(600)
  summary: string;

  @IsNotEmpty({ message: 'Article body is required' })
  @IsString()
  body: string;

  @IsOptional()
  @IsIn(['article', 'video'], { message: 'Post type must be article or video' })
  postType?: BlogPostType;

  @IsOptional()
  @IsString()
  rawVideoUrl?: string;

  @IsOptional()
  @IsIn(['draft', 'scheduled', 'published', 'archived'])
  status?: BlogPostStatus;

  @IsOptional()
  @IsString()
  scheduledAt?: string;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  categoryId?: number;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return [];
    if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
    if (typeof value === 'string') {
      return value
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
    }
    return [];
  })
  relatedProductIds?: string[];
}

export class QueryBlogPostsDto {
  @IsOptional()
  @IsString()
  q?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsIn(['article', 'video'])
  postType?: BlogPostType;

  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsIn(['draft', 'scheduled', 'published', 'archived', 'all'])
  status?: BlogPostStatus | 'all';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class TransitionBlogStatusDto {
  @IsNotEmpty()
  @IsIn(['draft', 'scheduled', 'published', 'archived'])
  status: BlogPostStatus;

  @IsOptional()
  @IsString()
  scheduledAt?: string;
}

export class CreateBlogCategoryDto {
  @IsNotEmpty({ message: 'Category name is required' })
  @IsString()
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;
}
