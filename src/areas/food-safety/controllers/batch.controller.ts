// Feature F07: Batch, manufacturing date, and expiry checker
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
import { BatchService, BatchCheckOutcome } from '../services/batch.service';
import { CheckBatchDto } from '../models/dto/check-batch.dto';
import { CreateFoodBatchDto } from '../models/dto/create-food-batch.dto';
import { UpdateBatchFlagDto } from '../models/dto/update-batch-flag.dto';
import { QueryBatchesDto, BatchFilterStatus } from '../models/dto/query-batches.dto';
import { AuthenticatedGuard } from '../../../common/guards/authenticated.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { Roles } from '../../../common/decorators/roles.decorator';

@Controller('safety/batches')
export class BatchController {
  constructor(private readonly batchService: BatchService) {}

  /**
   * Batch & Expiry Checker workbench + paginated batch ledger (Feature F07).
   */
  @Get()
  @Render('areas/food-safety/views/check-batch')
  async getBatchCheckerPage(
    @Req() req: Request,
    @Query() query: QueryBatchesDto,
    @Query('batchCode') batchCode?: string,
    @Query('productBarcode') productBarcode?: string,
    @Query('productId') productId?: string,
    @Query('manufacturingDate') manufacturingDate?: string,
    @Query('expiryDate') expiryDate?: string,
    @Query('registered') registered?: string,
    @Query('flagged') flagged?: string,
    @Query('error') error?: string,
  ) {
    const user = req.session?.user || null;
    let checkResult: BatchCheckOutcome | null = null;
    let checkError: string | null = error ? decodeURIComponent(error) : null;

    if (batchCode && batchCode.trim()) {
      try {
        checkResult = await this.batchService.checkBatch(
          {
            batchCode: batchCode.trim(),
            productBarcode: productBarcode?.trim() || undefined,
            productId: productId ? Number(productId) : undefined,
            manufacturingDate: manufacturingDate?.trim() || undefined,
            expiryDate: expiryDate?.trim() || undefined,
          },
          user,
        );
      } catch (err) {
        checkError = err.message || 'Unable to verify batch details.';
      }
    }

    return this.buildWorkbenchViewModel(req, query, {
      checkResult,
      checkError,
      formInput: {
        batchCode: batchCode?.trim() || '',
        productBarcode: productBarcode?.trim() || '',
        productId: productId || '',
        manufacturingDate: manufacturingDate?.trim() || '',
        expiryDate: expiryDate?.trim() || '',
      },
      registered: registered === 'true',
      flagged: flagged === 'true',
    });
  }

  /**
   * Handle CSRF-protected batch & expiry check form submission (Feature F07).
   */
  @Post('check')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async handleBatchCheck(
    @Body() dto: CheckBatchDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    let checkResult: BatchCheckOutcome | null = null;
    let checkError: string | null = null;

    try {
      checkResult = await this.batchService.checkBatch(dto, req.session?.user || null);
    } catch (err) {
      checkError = err.message || 'Invalid batch or date input.';
    }

    const vm = await this.buildWorkbenchViewModel(req, {}, {
      checkResult,
      checkError,
      formInput: {
        batchCode: dto.batchCode || '',
        productBarcode: dto.productBarcode || '',
        productId: dto.productId ? String(dto.productId) : '',
        manufacturingDate: dto.manufacturingDate || '',
        expiryDate: dto.expiryDate || '',
      },
      registered: false,
      flagged: false,
    });

    return res.render('areas/food-safety/views/check-batch', vm);
  }

  /**
   * Render batch registration form for manufacturers and administrators (Feature F07).
   */
  @Get('register')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('manufacturer', 'admin')
  @Render('areas/food-safety/views/register-batch')
  async getRegisterBatchPage(@Req() req: Request) {
    const products = await this.batchService.getSelectableProducts(req.session.user);
    return {
      title: 'Register food batch — TrueLabel',
      activeNav: 'batches',
      products,
      user: req.session.user,
    };
  }

  /**
   * Register a new production batch (Feature F07).
   */
  @Post('register')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('manufacturer', 'admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async handleRegisterBatch(
    @Body() dto: CreateFoodBatchDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      await this.batchService.createBatch(dto, req.session.user);
      return res.redirect('/safety/batches?registered=true');
    } catch (err) {
      const products = await this.batchService.getSelectableProducts(req.session.user);
      return res.render('areas/food-safety/views/register-batch', {
        title: 'Register food batch — TrueLabel',
        activeNav: 'batches',
        error: err.message || 'Could not register batch.',
        formData: dto,
        products,
        user: req.session.user,
      });
    }
  }

  /**
   * Inspector / Admin update of batch safety flag status (Feature F07).
   */
  @Post(':id/flag')
  @UseGuards(AuthenticatedGuard, RolesGuard)
  @Roles('inspector', 'admin')
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  async handleUpdateFlag(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateBatchFlagDto,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      await this.batchService.updateBatchFlag(id, dto, req.session.user);
      return res.redirect('/safety/batches?flagged=true');
    } catch (err) {
      return res.redirect(`/safety/batches?error=${encodeURIComponent(err.message)}`);
    }
  }

  private async buildWorkbenchViewModel(
    req: Request,
    query: QueryBatchesDto,
    state: {
      checkResult: BatchCheckOutcome | null;
      checkError: string | null;
      formInput: Record<string, string>;
      registered: boolean;
      flagged: boolean;
    },
  ) {
    const statusFilter: BatchFilterStatus = query.status || 'all';
    const [paginated, stats, sampleBatches] = await Promise.all([
      this.batchService.getBatchesPaginated({
        q: query.q,
        status: statusFilter,
        page: query.page ? Number(query.page) : 1,
        limit: query.limit ? Number(query.limit) : 10,
      }),
      this.batchService.getStatistics(),
      this.batchService.getSampleBatches(6),
    ]);

    return {
      title: 'Batch and expiry checker — TrueLabel',
      activeNav: 'batches',
      user: req.session?.user || null,
      checkResult: state.checkResult,
      checkError: state.checkError,
      formInput: state.formInput,
      registered: state.registered,
      flagged: state.flagged,
      sampleBatches,
      batches: paginated.items,
      total: paginated.total,
      page: paginated.page,
      totalPages: paginated.totalPages,
      limit: paginated.limit,
      hasNextPage: paginated.hasNextPage,
      hasPrevPage: paginated.hasPrevPage,
      query: query.q || '',
      currentFilter: { status: statusFilter },
      stats,
      baseUrl: '/safety/batches?',
      itemName: 'batches',
    };
  }
}
