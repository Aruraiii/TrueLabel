// Features F06 & F07: Food safety documents, licence verification, and batch/expiry checker
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FoodSafetyDocument } from './models/food-safety-document.entity';
import { ManufacturerLicence } from './models/manufacturer-licence.entity';
import { FoodBatch } from './models/food-batch.entity';
import { FoodProduct } from '../food-catalog/models/food-product.entity';
import { FoodReport } from '../community/models/food-report.entity';
import { DocumentService } from './services/document.service';
import { BatchEvaluatorEngine } from './services/batch-evaluator.engine';
import { BatchService } from './services/batch.service';
import { SafetyDocumentController } from './controllers/safety-document.controller';
import { BatchController } from './controllers/batch.controller';
import { PersonalFoodModule } from '../personal-food/personal-food.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FoodSafetyDocument,
      ManufacturerLicence,
      FoodBatch,
      FoodProduct,
      FoodReport,
    ]),
    PersonalFoodModule,
  ],
  controllers: [SafetyDocumentController, BatchController],
  providers: [DocumentService, BatchEvaluatorEngine, BatchService],
  exports: [DocumentService, BatchEvaluatorEngine, BatchService],
})
export class FoodSafetyModule {}
