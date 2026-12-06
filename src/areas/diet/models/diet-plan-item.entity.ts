// Feature N4: Diet Plan Scheduled Meal Slot Item
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { DietPlan } from './diet-plan.entity';

export type MealSlotType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

@Entity('diet_plan_items')
export class DietPlanItem {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  dietPlanId: number;

  @ManyToOne(() => DietPlan, (plan) => plan.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dietPlanId' })
  dietPlan: DietPlan;

  @Column({ type: 'int' })
  dayOfWeek: number; // 1 (Mon / Day 1) through 7 (Day 7)

  @Column({ type: 'varchar', length: 20 })
  mealSlot: MealSlotType;

  @Index()
  @Column({ type: 'int', nullable: true })
  productId: number | null;

  @Column({ length: 200 })
  productNameSnapshot: string;

  @Column({ length: 100 })
  productCategorySnapshot: string;

  @Column({ type: 'float' })
  portionGrams: number;

  @Column({ type: 'varchar', length: 16, default: 'g' })
  servingUnit: string;

  @Column({ type: 'float' })
  calories: number;

  @Column({ type: 'float' })
  proteinGrams: number;

  @Column({ type: 'float' })
  carbsGrams: number;

  @Column({ type: 'float' })
  fatGrams: number;

  @Column({ default: false })
  isSwapped: boolean;

  @Column({ type: 'int', nullable: true })
  originalProductId: number | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  originalProductName: string | null;

  @Column({ default: false })
  isCompleted: boolean;

  @Column({ type: 'varchar', length: 40, nullable: true })
  completedAt: string | null;
}
