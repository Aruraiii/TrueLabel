// Feature F20: Watchlist, Scan History, and Change Alerts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export type WatchNotificationType =
  | 'moderation'
  | 'score_change'
  | 'label_change'
  | 'recall_alert'
  | 'cert_expiry'
  | 'product_status'
  | 'weekly_digest';

export type NotificationSeverity = 'info' | 'warning' | 'critical';

@Entity('notifications')
export class Notification {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  userId: number;

  @Index()
  @Column({ type: 'int', nullable: true })
  productId: number | null;

  @Column({ type: 'varchar', length: 30 })
  type: WatchNotificationType;

  @Column({ type: 'varchar', length: 20, default: 'info' })
  severity: NotificationSeverity;

  @Column({ length: 200 })
  title: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  linkUrl: string | null;

  @Index()
  @Column({ default: false })
  isRead: boolean;

  @Index()
  @Column({ type: 'varchar', length: 150, nullable: true })
  sourceRef: string | null;

  @Index()
  @CreateDateColumn()
  createdAt: Date;
}
