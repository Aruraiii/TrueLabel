import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { BlogCategory } from './blog-category.entity';

export type BlogPostType = 'article' | 'video';
export type BlogPostStatus = 'draft' | 'scheduled' | 'published' | 'archived';

/**
 * Feature N6: Health and food blog/vlog post
 * Supports admin-published articles and privacy-friendly YouTube/Vimeo video embeds,
 * lifecycle transitions (draft -> scheduled -> published -> archived), and related catalog foods.
 */
@Entity('blog_posts')
export class BlogPost {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 200 })
  title: string;

  @Index({ unique: true })
  @Column({ length: 220, unique: true })
  slug: string;

  @Column({ type: 'text' })
  summary: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ length: 20, default: 'article' })
  postType: BlogPostType;

  @Column({ type: 'text', nullable: true })
  rawVideoUrl: string | null;

  @Column({ type: 'text', nullable: true })
  embedUrl: string | null;

  @Index()
  @Column({ length: 20, default: 'draft' })
  status: BlogPostStatus;

  @Index()
  @Column({ nullable: true })
  scheduledAt: Date | null;

  @Index()
  @Column({ nullable: true })
  publishedAt: Date | null;

  @Column({ type: 'int' })
  authorId: number;

  @Column({ length: 150 })
  authorName: string;

  @Index()
  @Column({ type: 'int', nullable: true })
  categoryId: number | null;

  @ManyToOne(() => BlogCategory, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'categoryId' })
  category: BlogCategory | null;

  @Column({ type: 'simple-array', nullable: true })
  relatedProductIds: string[] | null;

  @Column({ type: 'int', default: 0 })
  viewCount: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
