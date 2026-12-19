import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppCacheService } from '../../../common/cache/app-cache.service';
import { DOMAIN_EVENTS } from '../../../common/events/domain-events';
import { FoodProduct } from '../../food-catalog/models/food-product.entity';
import { User } from '../../identity/models/user.entity';
import { FoodReport, ReportCategory, ReportStatus } from '../models/food-report.entity';
import { ReportEvidence } from '../models/report-evidence.entity';
import { CreateReportDto, UpdateReportStatusDto } from '../models/dto/create-report.dto';
import {
  EvidenceUpload,
  ReportEvidenceService,
  ResolvedEvidence,
} from './report-evidence.service';

export interface ReportQueueFilter {
  status?: string;
  category?: string;
}

export interface ReportStatistics {
  total: number;
  pending: number;
  investigating: number;
  confirmed: number;
  resolved: number;
  dismissed: number;
  batchClusters: number;
}

const CATEGORY_LABELS: Record<ReportCategory, string> = {
  counterfeit: 'Suspected counterfeit',
  spoiled: 'Spoiled food',
  contaminated: 'Suspected contamination',
  damaged: 'Damaged packaging',
  mislabelled: 'Misleading or incorrect label',
};

const STATUS_LABELS: Record<ReportStatus, string> = {
  pending: 'Submitted',
  investigating: 'Under review',
  confirmed: 'Confirmed',
  resolved: 'Resolved',
  dismissed: 'Rejected',
};

// F14: A rejected complaint is closed. Confirmed complaints require a resolution.
const NEXT: Record<ReportStatus, ReportStatus[]> = {
  pending: ['investigating'],
  investigating: ['confirmed', 'dismissed'],
  confirmed: ['resolved'],
  dismissed: [],
  resolved: [],
};

@Injectable()
export class ReportService {
  constructor(
    @InjectRepository(FoodReport)
    private readonly reportRepo: Repository<FoodReport>,
    @InjectRepository(FoodProduct)
    private readonly productRepo: Repository<FoodProduct>,
    @InjectRepository(ReportEvidence)
    private readonly evidenceRepo: Repository<ReportEvidence>,
    private readonly evidenceStorage: ReportEvidenceService,
    @Optional()
    @InjectRepository(User)
    private readonly userRepo?: Repository<User>,
    @Optional() private readonly cache?: AppCacheService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  private async emitReportChanged(productId: number, reportId?: number): Promise<void> {
    if (this.eventEmitter) {
      this.eventEmitter.emit(DOMAIN_EVENTS.REPORT_CHANGED, { productId, reportId });
    } else if (this.cache) {
      await this.cache.handleReportChanged({ productId, reportId });
    }
  }

  // Feature F13: Verify target product exists and is active before opening complaint form.
  async getProduct(productId: number) {
    const product = await this.productRepo.findOne({
      where: { id: productId, status: 'active' },
    });
    if (!product) throw new NotFoundException('Food product not found');
    return product;
  }

  // Feature F13: Issue a unique reference number even when no photo is attached.
  async create(productId: number, userId: number, dto: CreateReportDto, photo?: EvidenceUpload) {
    await this.getProduct(productId);
    if (this.userRepo) {
      const reporter = await this.userRepo.findOne({ where: { id: userId } });
      if (!reporter) {
        throw new NotFoundException(
          'Your session account could not be verified. Please sign out and sign in again (or re-select your role).',
        );
      }
    }
    if (!dto.description?.trim() || dto.description.trim().length < 20) {
      throw new BadRequestException('Please explain the problem in at least 20 characters');
    }
    if (!dto.purchasePlace?.trim() || dto.purchasePlace.trim().length < 2) {
      throw new BadRequestException('Purchase location is required');
    }

    const referenceNumber =
      'TL-' +
      new Date().toISOString().slice(0, 10).replace(/-/g, '') +
      '-' +
      randomUUID().slice(0, 8).toUpperCase();
    const report = this.reportRepo.create({
      productId,
      userId,
      category: dto.category,
      batchCode: dto.batchCode?.trim() || null,
      purchasePlace: dto.purchasePlace.trim(),
      description: dto.description.trim(),
      referenceNumber,
      status: 'pending',
    });

    if (!photo) {
      const saved = await this.reportRepo.save(report);
      await this.emitReportChanged(productId, saved.id);
      return saved;
    }

    const mimeType = this.evidenceStorage.validatePhoto(photo);
    const extension =
      mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const initialPath = 'reports/' + randomUUID() + '.' + extension;
    // Upload first, then remove the private file if writing to the DB fails.
    const storedPath = (await this.evidenceStorage.upload(initialPath, photo, mimeType)) || initialPath;
    try {
      const saved = await this.reportRepo.save(report);
      const evidence = this.evidenceRepo.create({
        reportId: saved.id,
        filePath: storedPath,
        mimeType,
        byteSize: photo.size,
      });
      await this.evidenceRepo.save(evidence);
      await this.emitReportChanged(productId, saved.id);
      return saved;
    } catch (error) {
      await this.evidenceStorage.remove(storedPath).catch(() => undefined);
      throw error;
    }
  }

  // Feature F13: Private report history visible only to the reporting consumer.
  async forConsumer(userId: number) {
    const reports = await this.reportRepo.find({
      where: { userId },
      relations: ['product', 'evidence'],
      order: { createdAt: 'DESC' },
    });
    return reports.map((report) => this.formatReport(report, 1));
  }

  // Feature F13: Staff queue with same-product + batch-code linking counts.
  async queue() {
    const reports = await this.reportRepo.find({
      relations: ['product', 'author', 'evidence'],
      order: { createdAt: 'DESC' },
    });
    return this.attachLinkedCounts(reports);
  }

  // Feature F13: Fast aggregate complaint telemetry for dashboards without eager multi-table joins.
  async getQuickStats(): Promise<ReportStatistics> {
    const compute = async (): Promise<ReportStatistics> => {
      try {
        const [pending, investigating, confirmed, resolved, dismissed] = await Promise.all([
          this.reportRepo.count({ where: { status: 'pending' } }),
          this.reportRepo.count({ where: { status: 'investigating' } }),
          this.reportRepo.count({ where: { status: 'confirmed' } }),
          this.reportRepo.count({ where: { status: 'resolved' } }),
          this.reportRepo.count({ where: { status: 'dismissed' } }),
        ]);

        return {
          total: pending + investigating + confirmed + resolved + dismissed,
          pending,
          investigating,
          confirmed,
          resolved,
          dismissed,
          batchClusters: 0,
        };
      } catch {
        const q = await this.getQueueWithStats();
        return q.stats;
      }
    };

    if (this.cache) {
      return this.cache.getOrSet('reports:quick-stats', 5 * 60_000, compute);
    }
    return compute();
  }

  // Feature F13: Filtered inspector/admin complaint docket with telemetry counters.
  async getQueueWithStats(filter?: ReportQueueFilter) {
    const allReports = await this.reportRepo.find({
      relations: ['product', 'author', 'evidence'],
      order: { createdAt: 'DESC' },
    });
    const annotated = this.attachLinkedCounts(allReports);

    const clusterKeys = new Set<string>();
    for (const item of annotated) {
      if (item.batchCode && item.linkedCount > 1) {
        clusterKeys.add(`${item.productId}::${item.batchCode.toLowerCase()}`);
      }
    }

    const stats: ReportStatistics = {
      total: annotated.length,
      pending: annotated.filter((r) => r.status === 'pending').length,
      investigating: annotated.filter((r) => r.status === 'investigating').length,
      confirmed: annotated.filter((r) => r.status === 'confirmed').length,
      resolved: annotated.filter((r) => r.status === 'resolved').length,
      dismissed: annotated.filter((r) => r.status === 'dismissed').length,
      batchClusters: clusterKeys.size,
    };

    let filtered = annotated;
    if (filter?.status && filter.status !== 'all') {
      filtered = filtered.filter((r) => r.status === filter.status);
    }
    if (filter?.category && filter.category !== 'all') {
      filtered = filtered.filter((r) => r.category === filter.category);
    }

    const inspectors = await this.userRepo?.find({
      where: { role: 'inspector', isVerified: true }, select: ['id', 'name'], order: { name: 'ASC' },
    }) || [];
    return { reports: filtered.map(r => ({
      ...r, inspector: inspectors.find(i => i.id === r.inspectorId)?.name,
    })), stats, inspectors };
  }

  // Feature F13: Private evidence requires either the reporter or inspector/admin role.
  async evidenceUrl(reportId: number, user: { id: number; role: string }) {
    const evidence = await this.requireAuthorizedEvidence(reportId, user);
    return this.evidenceStorage.signedUrl(evidence.filePath);
  }

  // Feature F13: Resolve either signed cloud URL or local private file with RBAC enforcement.
  async getEvidenceAccess(
    reportId: number,
    user: { id: number; role: string },
  ): Promise<{ access: ResolvedEvidence; mimeType: string }> {
    const evidence = await this.requireAuthorizedEvidence(reportId, user);
    const access = await this.evidenceStorage.resolveEvidence(evidence.filePath);
    return { access, mimeType: evidence.mimeType };
  }

  // F14: Compare-and-set keeps the decision and timeline atomic across concurrent requests.
  async updateStatus(id: number, dto: UpdateReportStatusDto, user: { id: number; role: string }) {
    if (!['admin', 'inspector'].includes(user.role)) throw new ForbiddenException('Staff only');
    const report = await this.reportRepo.findOne({ where: { id } });
    if (!report) throw new NotFoundException('Complaint not found');
    const { status } = dto;
    if (!NEXT[report.status]?.includes(status)) throw new BadRequestException('Invalid investigation step');
    const note = typeof dto.note === 'string' ? dto.note.trim() : '';
    if (note.length < 5 || note.length > 500) throw new BadRequestException('Explain the update in 5–500 characters');
    if (report.inspectorId && report.inspectorId !== user.id && user.role !== 'admin') {
      throw new ForbiddenException('Only the assigned inspector or an administrator can decide this case');
    }
    const inspectorId = report.inspectorId || Number(dto.inspectorId || user.id);
    if (!report.inspectorId && (!Number.isSafeInteger(inspectorId) || !await this.userRepo?.findOne({
      where: { id: inspectorId, role: 'inspector', isVerified: true },
    }))) throw new BadRequestException('Select a verified inspector');
    const history = [...(report.history || []), {
      actorId: user.id, inspectorId, status, note, at: new Date().toISOString(),
    }];
    const result = await this.reportRepo.update({ id, status: report.status }, { status, inspectorId, history });
    if (!result.affected) throw new ConflictException('Case changed. Refresh the queue.');
    if (status === 'confirmed') {
      // F08 receives a referral, never an automatic public recall.
      this.eventEmitter?.emit(DOMAIN_EVENTS.REPORT_CONFIRMED, {
        reportId: id, productId: report.productId, batchCode: report.batchCode, inspectorId,
      });
    }
    await this.emitReportChanged(report.productId, id);
    return { ...report, status, inspectorId, history };
  }

  private async requireAuthorizedEvidence(
    reportId: number,
    user: { id: number; role: string },
  ): Promise<ReportEvidence> {
    const report = await this.reportRepo.findOne({
      where: { id: reportId },
      relations: ['evidence'],
    });
    if (!report) throw new NotFoundException('Complaint not found');
    const staff = user.role === 'inspector' || user.role === 'admin';
    if (!staff && report.userId !== user.id) {
      throw new ForbiddenException('This photo does not belong to you');
    }
    const evidence = report.evidence?.[0];
    if (!evidence) throw new NotFoundException('Photo evidence not found');
    return evidence;
  }

  private attachLinkedCounts(reports: FoodReport[]) {
    return reports.map((report) => {
      const normalizedBatch = report.batchCode?.trim().toLowerCase() || '';
      const linkedCount = normalizedBatch
        ? reports.filter(
            (candidate) =>
              candidate.productId === report.productId &&
              (candidate.batchCode?.trim().toLowerCase() || '') === normalizedBatch,
          ).length
        : 1;
      return this.formatReport(report, linkedCount);
    });
  }

  private formatReport(report: FoodReport, linkedCount: number) {
    return {
      ...report,
      needsAssignment: !report.inspectorId,
      steps: NEXT[report.status]?.map(value => ({ value, label: STATUS_LABELS[value] })),
      timeline: [
        { label: STATUS_LABELS.pending, at: report.createdAt && new Date(report.createdAt).toISOString(), note: '' },
        ...(!report.history?.length && report.status !== 'pending'
          ? [{ label: STATUS_LABELS[report.status], at: report.updatedAt && new Date(report.updatedAt).toISOString(), note: 'Legacy status' }]
          : []),
        ...(report.history || []).map(h => ({ label: STATUS_LABELS[h.status], at: h.at, note: h.note })),
      ],
      linkedCount,
      hasLinkedBatchCluster: Boolean(report.batchCode && linkedCount > 1),
      categoryLabel: CATEGORY_LABELS[report.category] || report.category,
      statusLabel: STATUS_LABELS[report.status] || report.status,
      submittedOn: report.createdAt
        ? new Date(report.createdAt).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          })
        : '—',
    };
  }
}
