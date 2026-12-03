// Feature F20: Watchlist, Scan History, and Change Alerts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export type ScanCheckType = 'product_view' | 'barcode_lookup' | 'batch_check';
export type ScanResultStatus =
  | 'safe'
  | 'caution'
  | 'critical_allergen'
  | 'banned'
  | 'not_found';

@Entity('food_scan_history')
export class FoodScanHistory {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  userId: number;

  @Index()
  @Column({ type: 'int', nullable: true })
  productId: number | null;

  @Column({ length: 64 })
  barcode: string;

  @Column({ length: 200 })
  productName: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  productBrand: string | null;

  @Column({ type: 'varchar', length: 30, default: 'product_view' })
  checkType: ScanCheckType;

  @Column({ type: 'varchar', length: 30, default: 'safe' })
  resultStatus: ScanResultStatus;

  @Column({ type: 'float', nullable: true })
  qualityScoreSnapshot: number | null;

  @Column({ type: 'text' })
  summaryText: string;

  @Column({ type: 'float', nullable: true })
  checkedAtEpoch?: number;

  @Index()
  @CreateDateColumn()
  checkedAt: Date;
}
