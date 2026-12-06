// Feature N4 & N3: Diet Templates (Clinically Sourced Presets)
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export type DietTemplateType = 'overall_weekly' | 'recovery';
export type DietGoalType = 'weight_loss' | 'maintenance' | 'muscle_gain';

@Entity('diet_templates')
export class DietTemplate {
  @PrimaryGeneratedColumn()
  id: number;

  @Index({ unique: true })
  @Column({ length: 80, unique: true })
  templateKey: string;

  @Column({ type: 'varchar', length: 30, default: 'overall_weekly' })
  templateType: DietTemplateType;

  @Column({ length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 30, default: 'maintenance' })
  goalType: DietGoalType;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'int', default: 0 })
  calorieAdjustment: number;

  @Column({ type: 'int', default: 25 })
  proteinPct: number;

  @Column({ type: 'int', default: 50 })
  carbsPct: number;

  @Column({ type: 'int', default: 25 })
  fatPct: number;

  @Column({ type: 'varchar', length: 255 })
  sourceCitation: string;

  @Column({ type: 'varchar', length: 30, default: 'approved' })
  reviewStatus: 'approved' | 'pending';

  @Column({ type: 'varchar', length: 50, nullable: true })
  reviewedByRole: string | null;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
