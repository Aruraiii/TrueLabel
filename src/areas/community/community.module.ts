import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FoodProduct } from '../food-catalog/models/food-product.entity';
import { User } from '../identity/models/user.entity';
import { FoodReview } from './models/food-review.entity';
import { ModerationAction } from './models/moderation-action.entity';
import { FoodReport } from './models/food-report.entity';
import { ReportEvidence } from './models/report-evidence.entity';
import { ReviewController } from './controllers/review.controller';
import { ReportController } from './controllers/report.controller';
import { ReviewService } from './services/review.service';
import { ReportService } from './services/report.service';
import { ReportEvidenceService } from './services/report-evidence.service';

import { CommunityPost, PostComment, PostReaction, CommunityContentFlag } from './models/community-post.entity';
import { CommunityController } from './controllers/community.controller';
import { CommunityService } from './services/community.service';

// Feature F11 & F13: Community Area Module Registration
@Module({
  imports: [TypeOrmModule.forFeature([
    FoodReview, FoodReport, ModerationAction, ReportEvidence, FoodProduct, User,
    CommunityPost, PostComment, PostReaction, CommunityContentFlag,
  ])],
  controllers: [ReviewController, ReportController, CommunityController],
  providers: [ReviewService, ReportService, ReportEvidenceService, CommunityService],
  exports: [ReviewService, ReportService, CommunityService],
})
export class CommunityModule {}
