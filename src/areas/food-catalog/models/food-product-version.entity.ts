import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { FoodProduct } from './food-product.entity';

/**
 * Feature F21: Formulation and label change tracking
 * Stores immutable snapshots of declared ingredients, nutrition facts, dietary tags,
 * and serving metadata for each product revision without overwriting prior versions.
 */
@Entity('food_product_versions')
@Index(['productId', 'versionNumber'], { unique: true })
export class FoodProductVersion {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  productId: number;

  @Column({ type: 'int' })
  versionNumber: number;

  @Column({ type: 'text', nullable: true })
  changeSummary: string | null;

  @Column({ type: 'text' })
  ingredientsJson: string;

  @Column({ type: 'text' })
  nutritionFactsJson: string;

  @Column({ type: 'text', nullable: true })
  dietaryTagsJson: string | null;

  @Column({ type: 'float', default: 100 })
  servingSize: number;

  @Column({ length: 20, default: 'g' })
  servingUnit: string;

  @Column({ type: 'float', nullable: true })
  qualityScore: number | null;

  @Column({ type: 'int', nullable: true })
  scoreSnapshotId: number | null;

  @Column({ type: 'int', nullable: true })
  changedById: number | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  changedByName: string | null;

  @ManyToOne(() => FoodProduct, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product: FoodProduct;

  @CreateDateColumn()
  createdAt: Date;
}
