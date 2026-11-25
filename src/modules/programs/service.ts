import { requireTenantContext, type TenantContext } from '@/platform/tenant-context.js';
import { NotFoundError, ConflictError, BadRequestError } from '@/platform/errors.js';
import { generateUuid } from '@/platform/ids.js';
import { normalizeSlug, generateSlug } from '@/platform/slug.js';
import { buildPaginationMeta, type PaginationMeta } from '@/platform/pagination.js';
import { eventBus as defaultEventBus, type TypedEventBus } from '@/platform/events.js';
import { programsRepository, type ProgramsRepository } from './repository.js';
import { programPlanLimitChecker, type ProgramPlanLimitChecker } from './limits.js';
import { buildProgramJoinUrl, generateQrCode, type GeneratedQr } from './qr.js';
import type { Program } from '@/db/schema/programs.js';
import type {
  CreateProgramInput,
  UpdateProgramInput,
  ListProgramsQuery,
  ProgramQrQuery,
} from './schemas.js';

export interface ProgramsServiceDependencies {
  repository?: ProgramsRepository;
  limitChecker?: ProgramPlanLimitChecker;
  getTenantContext?: () => TenantContext;
  idGenerator?: () => string;
  eventBus?: TypedEventBus;
}

export class ProgramsService {
  private repository: ProgramsRepository;
  private limitChecker: ProgramPlanLimitChecker;
  private getTenantContext: () => TenantContext;
  private idGenerator: () => string;
  private eventBus: TypedEventBus;

  constructor(deps: ProgramsServiceDependencies = {}) {
    this.repository = deps.repository ?? programsRepository;
    this.limitChecker = deps.limitChecker ?? programPlanLimitChecker;
    this.getTenantContext = deps.getTenantContext ?? requireTenantContext;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.eventBus = deps.eventBus ?? defaultEventBus;
  }

  async listPrograms(query: ListProgramsQuery): Promise<{ data: Program[]; meta: PaginationMeta }> {
    const context = this.getTenantContext();

    const { items, total } = await this.repository.list(context.businessId, {
      status: query.status,
      page: query.page,
      limit: query.limit,
    });

    return {
      data: items,
      meta: buildPaginationMeta(total, { page: query.page, limit: query.limit }),
    };
  }

  async getProgram(id: string): Promise<Program> {
    const context = this.getTenantContext();
    const program = await this.repository.findById(context.businessId, id);

    if (!program) {
      throw new NotFoundError('Program not found');
    }

    return program;
  }

  async createProgram(input: CreateProgramInput): Promise<Program> {
    const context = this.getTenantContext();

    // 1. Check plan limit hook
    await this.limitChecker.checkProgramLimit(context.businessId);

    // 2. Resolve slug
    let slug: string;
    if (input.slug) {
      slug = normalizeSlug(input.slug);
      const exists = await this.repository.slugExists(slug);
      if (exists) {
        throw new ConflictError('A program with this slug already exists');
      }
    } else {
      slug = await generateSlug(
        input.name,
        (candidate) => this.repository.slugExists(candidate),
        'program',
      );
    }

    // 3. Create program in draft status
    const programId = this.idGenerator();
    const created = await this.repository.create({
      id: programId,
      businessId: context.businessId,
      name: input.name,
      slug,
      type: input.type ?? 'stamps',
      stampsRequired: input.stampsRequired,
      rewardText: input.rewardText,
      status: 'draft',
      design: input.design ?? {},
    });

    // 4. Emit domain event
    await this.eventBus.emit('program.created', {
      businessId: context.businessId,
      programId: created.id,
      name: created.name,
      slug: created.slug,
    });

    return created;
  }

  async updateProgram(id: string, input: UpdateProgramInput): Promise<Program> {
    const context = this.getTenantContext();
    const existing = await this.repository.findById(context.businessId, id);

    if (!existing) {
      throw new NotFoundError('Program not found');
    }

    if (existing.status === 'archived') {
      throw new BadRequestError('Cannot update an archived program');
    }

    if (existing.status === 'published') {
      if (input.stampsRequired !== undefined && input.stampsRequired !== existing.stampsRequired) {
        throw new BadRequestError('Cannot modify stamps required on a published program');
      }
      if (input.slug !== undefined && input.slug !== existing.slug) {
        throw new BadRequestError('Cannot modify slug on a published program');
      }
    }

    let resolvedSlug: string | undefined = undefined;
    if (input.slug !== undefined) {
      resolvedSlug = normalizeSlug(input.slug);
      if (resolvedSlug !== existing.slug) {
        const exists = await this.repository.slugExists(resolvedSlug, id);
        if (exists) {
          throw new ConflictError('A program with this slug already exists');
        }
      }
    }

    const updated = await this.repository.update(context.businessId, id, {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(resolvedSlug !== undefined ? { slug: resolvedSlug } : {}),
      ...(input.stampsRequired !== undefined ? { stampsRequired: input.stampsRequired } : {}),
      ...(input.rewardText !== undefined ? { rewardText: input.rewardText } : {}),
      ...(input.design !== undefined ? { design: input.design } : {}),
    });

    if (!updated) {
      throw new NotFoundError('Program not found');
    }

    return updated;
  }

  async publishProgram(id: string): Promise<Program> {
    const context = this.getTenantContext();
    const existing = await this.repository.findById(context.businessId, id);

    if (!existing) {
      throw new NotFoundError('Program not found');
    }

    if (existing.status === 'published') {
      throw new BadRequestError('Program is already published');
    }

    if (existing.status === 'archived') {
      throw new BadRequestError('Cannot publish an archived program');
    }

    const updated = await this.repository.update(context.businessId, id, {
      status: 'published',
    });

    if (!updated) {
      throw new NotFoundError('Program not found');
    }

    await this.eventBus.emit('program.published', {
      businessId: context.businessId,
      programId: updated.id,
      slug: updated.slug,
    });

    return updated;
  }

  async archiveProgram(id: string): Promise<Program> {
    const context = this.getTenantContext();
    const existing = await this.repository.findById(context.businessId, id);

    if (!existing) {
      throw new NotFoundError('Program not found');
    }

    if (existing.status === 'archived') {
      throw new BadRequestError('Program is already archived');
    }

    const updated = await this.repository.update(context.businessId, id, {
      status: 'archived',
    });

    if (!updated) {
      throw new NotFoundError('Program not found');
    }

    await this.eventBus.emit('program.archived', {
      businessId: context.businessId,
      programId: updated.id,
    });

    return updated;
  }

  async getProgramById(businessId: string, id: string): Promise<Program | null> {
    return this.repository.findById(businessId, id);
  }

  async getPublishedPrograms(businessId: string): Promise<Program[]> {
    const { items } = await this.repository.list(businessId, {
      status: 'published',
      page: 1,
      limit: 100,
    });
    return items;
  }

  async getPublishedProgramBySlug(slug: string): Promise<Program | null> {
    const program = await this.repository.findBySlug(slug);
    if (!program || program.status !== 'published') {
      return null;
    }
    return program;
  }

  async generateJoinQr(
    id: string,
    query: Partial<ProgramQrQuery> = {},
  ): Promise<{ program: Program; qr: GeneratedQr; joinUrl: string; filename: string }> {
    const context = this.getTenantContext();
    const program = await this.repository.findById(context.businessId, id);

    if (!program) {
      throw new NotFoundError('Program not found');
    }

    if (program.status === 'archived') {
      throw new BadRequestError('Cannot generate QR code for an archived program');
    }

    const format = query.format ?? 'png';
    const joinUrl = buildProgramJoinUrl(program.slug);
    const qr = await generateQrCode(joinUrl, {
      format,
      size: query.size,
      margin: query.margin,
    });

    const filename = `qr-${program.slug}.${format}`;
    return { program, qr, joinUrl, filename };
  }
}

export const programsService = new ProgramsService();
