// Feature F08: Food recall and safety alerts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';

export type FoodAlertType = 'recall' | 'advisory';
export type FoodAlertSeverity = 'critical' | 'warning' | 'info';
export type FoodAlertStatus = 'open' | 'closed';

@Entity('food_alerts')
export class FoodAlert {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ unique: true, length: 64 })
  referenceCode: string;

  @Index()
  @Column({ type: 'int' })
  productId: number;

  @ManyToOne(() => FoodProduct, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product?: FoodProduct;

  @Column({ length: 200 })
  productName: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  productBrand: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  productBarcode: string | null;

  @Column({ type: 'int', nullable: true })
  batchId: number | null;

  @Index()
  @Column({ type: 'varchar', length: 80, nullable: true })
  batchCode: string | null;

  @Column({ type: 'varchar', length: 20, default: 'recall' })
  alertType: FoodAlertType;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'warning' })
  severity: FoodAlertSeverity;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'open' })
  status: FoodAlertStatus;

  @Column({ length: 200 })
  title: string;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'text', nullable: true })
  guidance: string | null;

  @Column({ type: 'date', nullable: true })
  affectedStartDate: string | null;

  @Column({ type: 'date', nullable: true })
  affectedEndDate: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  sourceReportRef: string | null;

  @Column({ type: 'int' })
  issuedById: number;

  @Column({ length: 150 })
  issuedByName: string;

  @Column()
  issuedAt: Date;

  @Column({ type: 'int', nullable: true })
  closedById: number | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  closedByName: string | null;

  @Column({ nullable: true })
  closedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  closureNote: string | null;

  @Column({ type: 'int', default: 0 })
  watchersNotifiedCount: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
