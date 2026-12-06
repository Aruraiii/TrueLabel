// Feature N4: Sourced Diet Templates Seed Data
import { DietGoalType, DietTemplateType } from '../../areas/diet/models/diet-template.entity';

export interface SeedDietTemplateDefinition {
  templateKey: string;
  templateType: DietTemplateType;
  name: string;
  goalType: DietGoalType;
  description: string;
  calorieAdjustment: number;
  proteinPct: number;
  carbsPct: number;
  fatPct: number;
  sourceCitation: string;
  reviewStatus: 'approved' | 'pending';
  reviewedByRole: string;
  isActive: boolean;
}

export const SEED_DIET_TEMPLATES: SeedDietTemplateDefinition[] = [
  {
    templateKey: 'overall_weight_loss_moderate',
    templateType: 'overall_weekly',
    name: 'Moderate Calorie Deficit (WHO/AMDR Balanced)',
    goalType: 'weight_loss',
    description:
      'Sustainable -500 kcal daily deficit with elevated protein proportion (30% protein, 45% carbs, 25% fats) to preserve lean mass within clinical safe floors.',
    calorieAdjustment: -500,
    proteinPct: 30,
    carbsPct: 45,
    fatPct: 25,
    sourceCitation:
      'WHO Healthy Diet Fact Sheet & US National Academies AMDR (Protein 10–35%, Carbs 45–65%, Fat 20–35%)',
    reviewStatus: 'approved',
    reviewedByRole: 'admin_nutrition_review',
    isActive: true,
  },
  {
    templateKey: 'overall_maintenance_balanced',
    templateType: 'overall_weekly',
    name: 'Energy Maintenance & Glycemic Balance',
    goalType: 'maintenance',
    description:
      'Matches Total Daily Energy Expenditure (0 kcal offset) using whole grains, plant/dairy proteins, and low-added-sugar packaged staples (25% protein, 50% carbs, 25% fats).',
    calorieAdjustment: 0,
    proteinPct: 25,
    carbsPct: 50,
    fatPct: 25,
    sourceCitation:
      'Mifflin-St Jeor TDEE Maintenance Protocol & Dietary Guidelines 2020–2025 AMDR',
    reviewStatus: 'approved',
    reviewedByRole: 'admin_nutrition_review',
    isActive: true,
  },
  {
    templateKey: 'overall_muscle_gain_surplus',
    templateType: 'overall_weekly',
    name: 'Lean Strength & Recovery Surplus (+300 kcal)',
    goalType: 'muscle_gain',
    description:
      'Conservative +300 kcal controlled surplus paired with 30% protein, 45% carbohydrate energy, and 25% fat for lean strength gain.',
    calorieAdjustment: 300,
    proteinPct: 30,
    carbsPct: 45,
    fatPct: 25,
    sourceCitation:
      'ISSN Position Stand on Diets & Body Composition (Mifflin-St Jeor + 300 kcal Surplus)',
    reviewStatus: 'approved',
    reviewedByRole: 'admin_nutrition_review',
    isActive: true,
  },
];
