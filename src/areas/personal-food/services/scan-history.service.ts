// Feature F20: Watchlist, Scan History, and Change Alerts
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  FoodScanHistory,
  ScanCheckType,
  ScanResultStatus,
} from '../models/food-scan-history.entity';
import { SearchHistoryDto } from '../models/dto/watchlist-query.dto';

const VISIBLE_CHECK_TYPES: ScanCheckType[] = ['barcode_lookup', 'batch_check'];

export interface RecordScanInput {
  userId: number;
  productId: number | null;
  barcode: string;
  productName: string;
  productBrand?: string | null;
  checkType: ScanCheckType;
  resultStatus: ScanResultStatus;
  qualityScoreSnapshot?: number | null;
  summaryText: string;
}

export interface PaginatedScanHistoryResult {
  items: FoodScanHistory[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

const DEDUP_WINDOW_MS = 2 * 60 * 1000;

@Injectable()
export class ScanHistoryService {
  private readonly inFlightScans = new Map<string, Promise<FoodScanHistory>>();

  constructor(
    @InjectRepository(FoodScanHistory)
    private readonly historyRepo: Repository<FoodScanHistory>,
  ) {}

  /**
   * Persist a product check / barcode scan / batch check with timestamp and result.
   * Coalesces concurrent identical requests and suppresses duplicate inserts within 2 minutes.
   */
  async recordScan(input: RecordScanInput): Promise<FoodScanHistory> {
    const lockKey = `${input.userId}:${input.barcode}:${input.checkType}`;
    const existingFlight = this.inFlightScans.get(lockKey);
    if (existingFlight) {
      return existingFlight;
    }

    const work = this.persistScanWithDedup(input).finally(() => {
      this.inFlightScans.delete(lockKey);
    });
    this.inFlightScans.set(lockKey, work);
    return work;
  }

  private async persistScanWithDedup(input: RecordScanInput): Promise<FoodScanHistory> {
    const latest = await this.historyRepo.findOne({
      where: {
        userId: input.userId,
        barcode: input.barcode,
        checkType: input.checkType,
      },
      order: { id: 'DESC' },
    });

    const nowMs = Date.now();
    const latestEpochMs =
      latest?.checkedAtEpoch !== undefined && latest?.checkedAtEpoch !== null
        ? Number(latest.checkedAtEpoch)
        : latest?.checkedAt
          ? new Date(latest.checkedAt).getTime()
          : NaN;

    if (
      latest &&
      latest.resultStatus === input.resultStatus &&
      Number.isFinite(latestEpochMs) &&
      nowMs - latestEpochMs < DEDUP_WINDOW_MS
    ) {
      return latest;
    }

    const now = new Date(nowMs);
    const entry = this.historyRepo.create({
      userId: input.userId,
      productId: input.productId,
      barcode: input.barcode,
      productName: input.productName,
      productBrand: input.productBrand || null,
      checkType: input.checkType,
      resultStatus: input.resultStatus,
      qualityScoreSnapshot:
        input.qualityScoreSnapshot !== undefined ? input.qualityScoreSnapshot : null,
      summaryText: input.summaryText,
      checkedAtEpoch: nowMs,
      checkedAt: now,
    });

    return this.historyRepo.save(entry);
  }

  /**
   * Retrieve DB-paginated scan & check history for a consumer (owner-only).
   */
  async getUserHistory(
    userId: number,
    dto: SearchHistoryDto = {},
  ): Promise<PaginatedScanHistoryResult> {
    const page = Math.max(1, Number(dto.page) || 1);
    const limit = Math.max(1, Math.min(50, Number(dto.limit) || 12));
    const skip = (page - 1) * limit;

    const qb = this.historyRepo
      .createQueryBuilder('hist')
      .where('hist.userId = :userId', { userId })
      .andWhere('hist.checkType IN (:...visibleTypes)', {
        visibleTypes: VISIBLE_CHECK_TYPES,
      });

    if (dto.checkType && dto.checkType !== 'all') {
      qb.andWhere('hist.checkType = :checkType', { checkType: dto.checkType });
    }

    if (dto.resultStatus && dto.resultStatus !== 'all') {
      qb.andWhere('hist.resultStatus = :resultStatus', {
        resultStatus: dto.resultStatus,
      });
    }

    if (dto.q && dto.q.trim()) {
      const q = `%${dto.q.trim().toLowerCase()}%`;
      qb.andWhere(
        '(LOWER(hist.productName) LIKE :q OR LOWER(COALESCE(hist.productBrand, \'\')) LIKE :q OR hist.barcode LIKE :barcodeQ)',
        { q, barcodeQ: `%${dto.q.trim()}%` },
      );
    }

    qb.orderBy('hist.checkedAtEpoch', 'DESC', 'NULLS LAST')
      .addOrderBy('hist.checkedAt', 'DESC')
      .addOrderBy('hist.id', 'DESC')
      .skip(skip)
      .take(limit);

    const [items, total] = await qb.getManyAndCount();
    const totalPages = Math.ceil(total / limit) || 1;

    return {
      items,
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };
  }

  /**
   * Delete a single scan history entry (owner-only).
   */
  async deleteEntry(userId: number, entryId: number): Promise<void> {
    const entry = await this.historyRepo.findOne({ where: { id: entryId } });
    if (!entry) {
      throw new NotFoundException(`Scan history entry #${entryId} was not found`);
    }
    if (entry.userId !== userId) {
      throw new ForbiddenException('You can only delete your own scan history entries');
    }

    await this.historyRepo.delete(entryId);
  }

  /**
   * Lightweight count for Consumer Dashboard telemetry.
   */
  async countUserHistory(userId: number): Promise<number> {
    return this.historyRepo.count({
      where: { userId, checkType: In(VISIBLE_CHECK_TYPES) },
    });
  }
}
