// Feature N4: Overall Diet Plan Generator
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  Index,
} from 'typeorm';
import { DietGoalType, DietTemplateType } from './diet-template.entity';
import { DietPlanItem } from './diet-plan-item.entity';

export type DietPlanStatus = 'active' | 'archived';

@Entity('diet_plans')
export class DietPlan {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  userId: number;

  @Column({ type: 'int', nullable: true })
  templateId: number | null;

  @Column({ type: 'varchar', length: 30, default: 'overall_weekly' })
  planType: DietTemplateType;

  @Column({ type: 'varchar', length: 30, default: 'maintenance' })
  goal: DietGoalType;

  @Column({ type: 'int' })
  bmr: number;

  @Column({ type: 'int' })
  tdee: number;

  @Column({ type: 'int' })
  targetCalories: number;

  @Column({ type: 'int' })
  targetProteinGrams: number;

  @Column({ type: 'int' })
  targetCarbsGrams: number;

  @Column({ type: 'int' })
  targetFatGrams: number;

  @Column({ type: 'text' })
  formulaDescription: string;

  @Column({ type: 'varchar', length: 20 })
  startDate: string;

  @Column({ type: 'varchar', length: 20 })
  endDate: string;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: DietPlanStatus;

  @Column({ type: 'float', default: 0 })
  adherencePercentage: number;

  @Column({ type: 'varchar', length: 30, default: 'meal_checkoff' })
  adherenceSource: 'meal_checkoff' | 'intake_log';

  @OneToMany(() => DietPlanItem, (item) => item.dietPlan, { cascade: true })
  items: DietPlanItem[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
