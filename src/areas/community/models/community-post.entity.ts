import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, Unique, Index } from 'typeorm';
import { FoodReview } from './food-review.entity';
import { User } from '../../identity/models/user.entity';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';

// Feature N5: Community Portal & Expert Q&A Entities
@Entity('community_posts')
export class CommunityPost {
  @PrimaryGeneratedColumn() id: number;
  @Column() userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' }) author: User;
  @Column({ type: 'int', nullable: true }) productId: number | null;
  @ManyToOne(() => FoodProduct, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'productId' }) product: FoodProduct | null;
  @Column({ type: 'varchar', length: 20 }) kind: 'experience' | 'question';
  @Column({ length: 150 }) title: string;
  @Column({ type: 'text' }) body: string;
  @Column({ length: 300, default: '' }) tags: string;
  @Column({ type: 'text', nullable: true, select: false }) photoData: string | null;
  @Column({ type: 'varchar', length: 30, nullable: true }) photoMime: string | null;
  @Column({ default: false }) resolved: boolean;
  @Index()
  @Column({ length: 20, default: 'visible' }) visibility: 'visible' | 'hidden';
  @CreateDateColumn() createdAt: Date;
}

@Entity('community_comments')
export class PostComment {
  @PrimaryGeneratedColumn() id: number;
  @Index() @Column() postId: number;
  @ManyToOne(() => CommunityPost, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'postId' }) post: CommunityPost;
  @Index() @Column({ type: 'int', nullable: true }) parentCommentId: number | null;
  @ManyToOne(() => PostComment, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'parentCommentId' }) parentComment: PostComment | null;
  @Column() userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' }) author: User;
  @Column({ type: 'text' }) body: string;
  @Column({ length: 20, default: 'visible' }) visibility: 'visible' | 'hidden';
  @CreateDateColumn() createdAt: Date;
}

@Entity('community_reactions')
@Unique(['postId', 'userId'])
export class PostReaction {
  @PrimaryGeneratedColumn() id: number;
  @Column() postId: number;
  @ManyToOne(() => CommunityPost, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'postId' }) post: CommunityPost;
  @Column() userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' }) author: User;
  @CreateDateColumn() createdAt: Date;
}


// F12: A review or a post (with optional reply) shares one queue.
@Entity('community_content_flags')
@Unique(['reviewId', 'userId'])
@Unique(['postId', 'commentKey', 'userId'])
export class CommunityContentFlag {
  @PrimaryGeneratedColumn() id: number;
  @Column({ type: 'int', nullable: true }) reviewId: number | null;
  @ManyToOne(() => FoodReview, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reviewId' }) review: FoodReview;
  @Column({ type: 'int', nullable: true }) postId: number | null;
  @ManyToOne(() => CommunityPost, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'postId' }) post: CommunityPost;
  @Column({ default: 0 }) commentKey: number; // 0 = post, otherwise comment ID
  @Column() userId: number;
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' }) reporter: User;
  @Column({ length: 500 }) reason: string;
  @Column({ length: 20, default: 'pending' }) status: string;
  @CreateDateColumn() createdAt: Date;
}
