// Feature F07: Batch, manufacturing date, and expiry checker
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

export type BatchFlagStatus = 'active' | 'recalled' | 'suspicious';

@Entity('food_batches')
export class FoodBatch {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ unique: true, length: 80 })
  batchCode: string;

  @Index()
  @Column({ type: 'int', nullable: true })
  productId: number | null;

  @ManyToOne(() => FoodProduct, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'productId' })
  product?: FoodProduct | null;

  @Index()
  @Column({ type: 'int', default: 1 })
  manufacturerId: number;

  @Column({ length: 200 })
  productName: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  productBrand: string | null;

  @Index()
  @Column({ type: 'varchar', length: 64, nullable: true })
  productBarcode: string | null;

  @Column({ type: 'date' })
  manufacturingDate: string;

  @Column({ type: 'date' })
  expiryDate: string;

  @Index()
  @Column({
    type: 'varchar',
    length: 30,
    default: 'active',
  })
  flaggedStatus: BatchFlagStatus;

  @Column({ type: 'text', nullable: true })
  flagReason: string | null;

  @Column({ type: 'int', nullable: true })
  flaggedById: number | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  flaggedByName: string | null;

  @Column({ nullable: true })
  flaggedAt: Date | null;

  @Column({ type: 'varchar', length: 180, nullable: true })
  facilityLocation: string | null;

  @Column({ type: 'int', nullable: true })
  quantityUnits: number | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
