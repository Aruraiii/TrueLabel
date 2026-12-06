// Feature N4: Overall Diet Plan Generator Controller
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Render,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthenticatedGuard } from '../../../common/guards/authenticated.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { DietPlanService } from '../services/diet-plan.service';
import {
  GenerateDietPlanDto,
  QueryDietPlansDto,
  SwapDietMealDto,
} from '../models/dto/diet-plan.dto';
import { DietGoalType } from '../models/diet-template.entity';

const GOAL_LABELS: Record<DietGoalType, string> = {
  weight_loss: 'Weight loss (-500 kcal)',
  maintenance: 'Balanced maintenance (TDEE)',
  muscle_gain: 'Lean muscle gain (+300 kcal)',
};

const SLOT_LABELS: Record<string, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

@Controller('diet/plans')
@UseGuards(AuthenticatedGuard, RolesGuard)
@Roles('consumer')
export class DietPlanController {
  constructor(private readonly dietPlanService: DietPlanService) {}

  @Get()
  @Render('areas/diet/views/index')
  async getPlansHome(
    @Req() req: Request,
    @Query() query: QueryDietPlansDto,
    @Query('error') error?: string,
    @Query('success') success?: string,
  ) {
    const userId = req.session.user.id;
    const [templates, eligibility, plansPage] = await Promise.all([
      this.dietPlanService.getActiveOverallTemplates(),
      this.dietPlanService.previewEligibility(userId, 'maintenance'),
      this.dietPlanService.getUserPlans(userId, query),
    ]);

    const decoratedPlans = plansPage.items.map((plan) => ({
      ...plan,
      goalLabel: GOAL_LABELS[plan.goal] || plan.goal,
      isArchived: plan.status === 'archived',
    }));

    return {
      title: 'Weekly Diet Plan Generator — TrueLabel',
      activeNav: 'diet',
      user: req.session.user,
      templates,
      eligibility,
      plans: decoratedPlans,
      total: plansPage.total,
      page: plansPage.page,
      totalPages: plansPage.totalPages,
      hasNextPage: plansPage.hasNextPage,
      hasPrevPage: plansPage.hasPrevPage,
      selectedStatus: query.status || 'all',
      error: error ? decodeURIComponent(error) : null,
      success: success ? decodeURIComponent(success) : null,
    };
  }

  @Post('generate')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async generatePlan(
    @Body() dto: GenerateDietPlanDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const plan = await this.dietPlanService.generateWeeklyPlan(
        req.session.user.id,
        dto,
      );
      return res.redirect(
        `/diet/plans/${plan.id}?success=${encodeURIComponent('7-day conflict-free diet plan generated.')}`,
      );
    } catch (err: any) {
      return res.redirect(
        `/diet/plans?error=${encodeURIComponent(err.message || 'Unable to generate diet plan.')}`,
      );
    }
  }

  @Get(':id')
  @Render('areas/diet/views/detail')
  async getPlanDetail(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Query('day') day?: string,
    @Query('success') success?: string,
    @Query('error') error?: string,
  ) {
    const plan = await this.dietPlanService.getPlanDetail(
      id,
      req.session.user.id,
    );

    const showAllDays = day === 'all';
    const activeDay = showAllDays ? 0 : Math.min(7, Math.max(1, Number(day) || 1));

    const dayBuckets = [1, 2, 3, 4, 5, 6, 7].map((dayNum) => {
      const dayItems = (plan.items || [])
        .filter((i) => i.dayOfWeek === dayNum)
        .map((i) => ({
          ...i,
          slotLabel: SLOT_LABELS[i.mealSlot] || i.mealSlot,
        }));
      const totalDayCalories = Math.round(
        dayItems.reduce((sum, item) => sum + Number(item.calories || 0), 0),
      );
      return {
        dayNum,
        isActive: !showAllDays && activeDay === dayNum,
        totalDayCalories,
        items: dayItems,
      };
    });

    const visibleDays = showAllDays
      ? dayBuckets
      : dayBuckets.filter((b) => b.dayNum === activeDay);

    return {
      title: `Weekly Diet Plan #${plan.id} — TrueLabel`,
      activeNav: 'diet',
      user: req.session.user,
      plan,
      goalLabel: GOAL_LABELS[plan.goal] || plan.goal,
      dayBuckets,
      visibleDays,
      activeDay,
      showAllDays,
      success: success ? decodeURIComponent(success) : null,
      error: error ? decodeURIComponent(error) : null,
    };
  }

  @Get(':id/items/:itemId/swap')
  @Render('areas/diet/views/swap')
  async getSwapCandidates(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Req() req: Request,
    @Query('page') page?: string,
    @Query('error') error?: string,
  ) {
    const data = await this.dietPlanService.getSwapCandidates(
      id,
      itemId,
      req.session.user.id,
      Number(page) || 1,
      8,
    );

    return {
      title: `Swap ${data.currentItem.productNameSnapshot} — TrueLabel`,
      activeNav: 'diet',
      user: req.session.user,
      plan: data.plan,
      currentItem: {
        ...data.currentItem,
        slotLabel: SLOT_LABELS[data.currentItem.mealSlot] || data.currentItem.mealSlot,
      },
      tolerancePct: data.tolerancePct,
      candidates: data.candidates,
      total: data.total,
      page: data.page,
      totalPages: data.totalPages,
      hasNextPage: data.hasNextPage,
      hasPrevPage: data.hasPrevPage,
      error: error ? decodeURIComponent(error) : null,
    };
  }

  @Post(':id/items/:itemId/swap')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async performSwap(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Body() dto: SwapDietMealDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const updated = await this.dietPlanService.swapMealItem(
        id,
        itemId,
        dto.newProductId,
        req.session.user.id,
      );
      return res.redirect(
        `/diet/plans/${id}?day=${updated.dayOfWeek}&success=${encodeURIComponent(`Meal swapped to ${updated.productNameSnapshot}.`)}`,
      );
    } catch (err: any) {
      return res.redirect(
        `/diet/plans/${id}/items/${itemId}/swap?error=${encodeURIComponent(err.message || 'Swap failed tolerance or profile safety check.')}`,
      );
    }
  }

  @Post(':id/items/:itemId/toggle')
  async toggleMealCompleted(
    @Param('id', ParseIntPipe) id: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { item, adherencePercentage } =
      await this.dietPlanService.toggleItemCompletion(
        id,
        itemId,
        req.session.user.id,
      );
    return res.redirect(
      `/diet/plans/${id}?day=${item.dayOfWeek}&success=${encodeURIComponent(`Updated meal log. Plan adherence: ${adherencePercentage}%.`)}`,
    );
  }

  @Post(':id/archive')
  async archivePlan(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await this.dietPlanService.archivePlan(id, req.session.user.id);
    return res.redirect(
      `/diet/plans?success=${encodeURIComponent('Diet plan archived.')}`,
    );
  }
}
