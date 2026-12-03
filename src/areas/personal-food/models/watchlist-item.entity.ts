// Feature F20: Watchlist, Scan History, and Change Alerts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('watchlist_items')
@Index(['userId', 'productId'], { unique: true })
export class WatchlistItem {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  userId: number;

  @Index()
  @Column({ type: 'int' })
  productId: number;

  @Column({ default: false })
  isMuted: boolean;

  @Column({ default: true })
  notifyScoreChange: boolean;

  @Column({ default: true })
  notifyLabelChange: boolean;

  @Column({ default: true })
  notifyRecall: boolean;

  @Column({ default: true })
  notifyCertExpiry: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
