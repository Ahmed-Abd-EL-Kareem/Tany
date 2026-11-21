import { NotFoundError } from '@/platform/errors.js';
import { generateUuid } from '@/platform/ids.js';
import { programsService as defaultProgramsService } from '@/modules/programs/index.js';
import { brandService as defaultBrandService } from '@/modules/brand/index.js';
import { config as globalConfig } from '@/config/env.js';
import type { Program } from '@/db/schema/programs.js';
import type { BusinessBrand } from '@/db/schema/brand.js';
import type { WalletClass } from '@/db/schema/wallet.js';
import { WalletRepository, walletRepository as defaultRepository } from './repository.js';
import { getWalletClient } from './index.js';
import { isWalletConfigured, parseWalletConfig } from './config.js';
import { mapProgramAndBrandToWalletClass } from './mapper.js';
import type { WalletClient } from './types.js';

export interface WalletServiceDependencies {
  repository?: WalletRepository;
  client?: WalletClient;
  programsService?: {
    getProgramById(businessId: string, id: string): Promise<Program | null>;
  };
  brandService?: {
    getBrand(explicitBusinessId?: string): Promise<BusinessBrand>;
  };
  idGenerator?: () => string;
  issuerId?: string;
  classPrefix?: string;
}

export class WalletService {
  private repository: WalletRepository;
  private client: WalletClient | null;
  private programsService: {
    getProgramById(businessId: string, id: string): Promise<Program | null>;
  };
  private brandService: {
    getBrand(explicitBusinessId?: string): Promise<BusinessBrand>;
  };
  private idGenerator: () => string;
  private explicitIssuerId?: string;
  private explicitClassPrefix?: string;

  constructor(deps: WalletServiceDependencies = {}) {
    this.repository = deps.repository ?? defaultRepository;
    this.client = deps.client ?? null;
    this.programsService = deps.programsService ?? defaultProgramsService;
    this.brandService = deps.brandService ?? defaultBrandService;
    this.idGenerator = deps.idGenerator ?? generateUuid;
    this.explicitIssuerId = deps.issuerId;
    this.explicitClassPrefix = deps.classPrefix;
  }

  private getClient(): WalletClient {
    if (this.client) return this.client;
    return getWalletClient();
  }

  private getIssuerAndPrefix(): { issuerId: string; classPrefix: string } {
    if (this.explicitIssuerId) {
      return {
        issuerId: this.explicitIssuerId,
        classPrefix: this.explicitClassPrefix || 'tany',
      };
    }

    if (isWalletConfigured(globalConfig)) {
      try {
        const walletConfig = parseWalletConfig(globalConfig);
        return {
          issuerId: walletConfig.issuerId,
          classPrefix: walletConfig.classPrefix,
        };
      } catch {
        // Fall back below
      }
    }

    return {
      issuerId: globalConfig.GOOGLE_WALLET_ISSUER_ID || '3388000000023247971',
      classPrefix: globalConfig.GOOGLE_WALLET_CLASS_PREFIX || 'tany_dev',
    };
  }

  async syncProgramClass(businessId: string, programId: string): Promise<WalletClass> {
    const program = await this.programsService.getProgramById(businessId, programId);
    if (!program) {
      throw new NotFoundError(`Program with id '${programId}' not found for business '${businessId}'`);
    }

    let brand: BusinessBrand | null = null;
    try {
      brand = await this.brandService.getBrand(businessId);
    } catch {
      brand = null;
    }

    const { issuerId, classPrefix } = this.getIssuerAndPrefix();
    const classPayload = mapProgramAndBrandToWalletClass({
      program,
      brand,
      issuerId,
      classPrefix,
    });

    const client = this.getClient();
    await client.createOrUpdateClass(classPayload);

    return this.repository.upsert({
      id: this.idGenerator(),
      businessId,
      programId,
      classId: classPayload.id,
    });
  }

  async getClassByProgram(businessId: string, programId: string): Promise<WalletClass | null> {
    return this.repository.findByProgramId(businessId, programId);
  }
}

export const walletService = new WalletService();
