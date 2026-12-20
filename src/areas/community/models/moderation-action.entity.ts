import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

// F12: Audit records survive removal of the original content.
@Entity('moderation_actions')
export class ModerationAction {
  @PrimaryGeneratedColumn() id: number;
  @Column() adminId: number;
  @Column() targetId: number;
  @Column({ length: 12 }) target: 'post' | 'comment' | 'review';
  @Column({ length: 12 }) action: 'hide' | 'restore' | 'dismiss' | 'delete';
  @Column({ length: 300 }) reason: string;
  @Column({ type: 'int', nullable: true }) flagId: number | null;
  @CreateDateColumn() createdAt: Date;
}
