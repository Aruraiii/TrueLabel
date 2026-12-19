// Features F06, F07 & F08: Safety documents, licence verification, batch/expiry checker, and recalls/alerts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FoodSafetyDocument } from './models/food-safety-document.entity';
import { ManufacturerLicence } from './models/manufacturer-licence.entity';
import { FoodBatch } from './models/food-batch.entity';
import { FoodAlert } from './models/food-alert.entity';
import { FoodProduct } from '../food-catalog/models/food-product.entity';
import { FoodReport } from '../community/models/food-report.entity';
import { DocumentService } from './services/document.service';
import { BatchEvaluatorEngine } from './services/batch-evaluator.engine';
import { BatchService } from './services/batch.service';
import { RecallAlertEngine } from './services/recall-alert.engine';
import { RecallService } from './services/recall.service';
import { SafetyDocumentController } from './controllers/safety-document.controller';
import { BatchController } from './controllers/batch.controller';
import { RecallController } from './controllers/recall.controller';
import { PersonalFoodModule } from '../personal-food/personal-food.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FoodSafetyDocument,
      ManufacturerLicence,
      FoodBatch,
      FoodAlert,
      FoodProduct,
      FoodReport,
    ]),
    PersonalFoodModule,
  ],
  controllers: [SafetyDocumentController, BatchController, RecallController],
  providers: [
    DocumentService,
    BatchEvaluatorEngine,
    BatchService,
    RecallAlertEngine,
    RecallService,
  ],
  exports: [
    DocumentService,
    BatchEvaluatorEngine,
    BatchService,
    RecallAlertEngine,
    RecallService,
  ],
})
export class FoodSafetyModule {}
