// Feature F08: Food recall and safety alerts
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
import { RecallService } from '../services/recall.service';
import { CreateFoodAlertDto } from '../models/dto/create-food-alert.dto';
import { CloseFoodAlertDto } from '../models/dto/close-food-alert.dto';
import { QueryAlertsDto } from '../models/dto/query-alerts.dto';
import { AuthenticatedGuard } from '../../../common/guards/authenticated.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';

@Controller('safety/alerts')
export class RecallController {
  constructor(private readonly recallService: RecallService) {}

  /**
   * Public recall and safety advisory docket with DB pagination and filters (Feature F08).
   */
  @Get()
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @Render('areas/food-safety/views/alerts')
  async getAlertsPage(
    @Query() query: QueryAlertsDto,
    @Req() req: Request,
    @Query('issued') issued?: string,
    @Query('closed') closed?: string,
    @Query('error') error?: string,
  ) {
    const statusFilter = query.status || 'all';
    const severityFilter = query.severity || 'all';
    const typeFilter = query.alertType || 'all';

    const [paginated, stats] = await Promise.all([
      this.recallService.getAlertsPaginated({
        ...query,
        status: statusFilter,
        severity: severityFilter,
        alertType: typeFilter,
        page: query.page ? Number(query.page) : 1,
        limit: query.limit ? Number(query.limit) : 10,
      }),
      this.recallService.getStatistics(),
    ]);

    let success: string | null = null;
    if (issued) {
      success = `Recall or advisory ${decodeURIComponent(issued)} issued. Watchers have been notified.`;
    } else if (closed === 'true') {
      success = 'Safety alert closed. Full audit history has been preserved.';
    }

    return {
      title: 'Recalls and safety alerts — TrueLabel',
      activeNav: 'alerts',
      user: req.session?.user || null,
      alerts: paginated.items,
      total: paginated.total,
      page: paginated.page,
      totalPages: paginated.totalPages,
      limit: paginated.limit,
      hasNextPage: paginated.hasNextPage,
      hasPrevPage: paginated.hasPrevPage,
      query: query.q || '',
      currentFilter: { status: statusFilter },
      selectedSeverity: severityFilter,
      selectedAlertType: typeFilter,
      stats,
      success,
      error: error ? decodeURIComponent(error) : null,
      baseUrl: '/safety/alerts?',
      itemName: 'alerts',
    };
  }

  /**
   * Render form to issue a new recall or safety advisory (Inspectors & Admins — Feature F08).
   * Accepts optional query prefill from F14 confirmed complaints (?productId=&batchCode=&reportRef=).
   */
  @Get('new')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('inspector', 'admin')
  @Render('areas/food-safety/views/issue-alert')
  async getIssueAlertPage(
    @Req() req: Request,
    @Query('productId') productId?: string,
    @Query('batchCode') batchCode?: string,
    @Query('reportRef') reportRef?: string,
  ) {
    const products = await this.recallService.getSelectableProducts();
    return {
      title: 'Issue food recall or safety advisory — TrueLabel',
      activeNav: 'alerts',
      products,
      formData: {
        productId: productId ? Number(productId) : '',
        batchCode: batchCode ? batchCode.trim() : '',
        sourceReportRef: reportRef ? reportRef.trim() : '',
        alertType: 'recall',
        severity: 'critical',
      },
      user: req.session.user,
    };
  }

  /**
   * Handle issuing a recall or safety advisory (Inspectors & Admins — Feature F08).
   */
  @Post()
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('inspector', 'admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async handleIssueAlert(
    @Body() dto: CreateFoodAlertDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const created = await this.recallService.issueAlert(dto, req.session.user);
      return res.redirect(
        `/safety/alerts?issued=${encodeURIComponent(created.referenceCode)}`,
      );
    } catch (err) {
      const products = await this.recallService.getSelectableProducts();
      return res.status(400).render('areas/food-safety/views/issue-alert', {
        title: 'Issue food recall or safety advisory — TrueLabel',
        activeNav: 'alerts',
        error: err.message || 'Unable to issue safety alert.',
        formData: dto,
        products,
        user: req.session.user,
      });
    }
  }

  /**
   * Close an open recall or advisory while retaining full audit trail (Inspectors & Admins — Feature F08).
   */
  @Post(':id/close')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('inspector', 'admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async handleCloseAlert(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CloseFoodAlertDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      await this.recallService.closeAlert(id, dto, req.session.user);
      return res.redirect('/safety/alerts?closed=true');
    } catch (err) {
      return res.redirect(
        `/safety/alerts?error=${encodeURIComponent(err.message || 'Could not close alert.')}`,
      );
    }
  }
}
