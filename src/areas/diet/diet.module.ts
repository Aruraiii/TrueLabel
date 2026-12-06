// Feature N4: Overall Diet Plan Generator Area Module
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DietTemplate } from './models/diet-template.entity';
import { DietPlan } from './models/diet-plan.entity';
import { DietPlanItem } from './models/diet-plan-item.entity';
import { FoodProduct } from '../food-catalog/models/food-product.entity';
import { Ingredient } from '../food-catalog/models/ingredient.entity';
import { NutritionFact } from '../food-catalog/models/nutrition-fact.entity';
import { PersonalFoodModule } from '../personal-food/personal-food.module';
import { DietGeneratorEngine } from './services/diet-generator.engine';
import { DietPlanService } from './services/diet-plan.service';
import { DietPlanController } from './controllers/diet-plan.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DietTemplate,
      DietPlan,
      DietPlanItem,
      FoodProduct,
      Ingredient,
      NutritionFact,
    ]),
    PersonalFoodModule,
  ],
  controllers: [DietPlanController],
  providers: [DietGeneratorEngine, DietPlanService],
  exports: [DietGeneratorEngine, DietPlanService],
})
export class DietModule {}
