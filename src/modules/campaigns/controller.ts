import { type Request, type Response, type NextFunction } from 'express';
import { campaignsService as defaultService, type CampaignsService } from './service.js';
import {
  listCampaignsQuerySchema,
  listCampaignSendsQuerySchema,
  campaignPreviewQuerySchema,
  campaignIdParamSchema,
} from './schemas.js';

export function createListCampaignsHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = listCampaignsQuerySchema.parse(req.query);
      const result = await service.listCampaigns(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export function createGetCampaignHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = campaignIdParamSchema.parse(req.params);
      const campaign = await service.getCampaign(id);
      res.status(200).json({ data: campaign });
    } catch (error) {
      next(error);
    }
  };
}

export function createCreateCampaignHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const campaign = await service.createCampaign(req.body);
      res.status(201).json({ data: campaign });
    } catch (error) {
      next(error);
    }
  };
}

export function createUpdateCampaignHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = campaignIdParamSchema.parse(req.params);
      const campaign = await service.updateCampaign(id, req.body);
      res.status(200).json({ data: campaign });
    } catch (error) {
      next(error);
    }
  };
}

export function createDeleteCampaignHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = campaignIdParamSchema.parse(req.params);
      await service.deleteCampaign(id);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  };
}

export function createScheduleCampaignHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = campaignIdParamSchema.parse(req.params);
      const campaign = await service.scheduleCampaign(id, req.body.scheduledAt);
      res.status(200).json({ data: campaign });
    } catch (error) {
      next(error);
    }
  };
}

export function createCancelCampaignHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = campaignIdParamSchema.parse(req.params);
      const campaign = await service.cancelCampaign(id);
      res.status(200).json({ data: campaign });
    } catch (error) {
      next(error);
    }
  };
}

export function createPreviewCampaignHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = campaignIdParamSchema.parse(req.params);
      const query = campaignPreviewQuerySchema.parse(req.query);
      const preview = await service.previewAudience(id, query.sampleLimit);
      res.status(200).json({ data: preview });
    } catch (error) {
      next(error);
    }
  };
}

export function createSendCampaignHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = campaignIdParamSchema.parse(req.params);
      const campaign = await service.sendCampaign(id);
      res.status(202).json({ data: campaign });
    } catch (error) {
      next(error);
    }
  };
}

export function createListCampaignSendsHandler(service: CampaignsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { id } = campaignIdParamSchema.parse(req.params);
      const query = listCampaignSendsQuerySchema.parse(req.query);
      const result = await service.listCampaignSends(id, query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export const listCampaignsHandler = createListCampaignsHandler();
export const getCampaignHandler = createGetCampaignHandler();
export const createCampaignHandler = createCreateCampaignHandler();
export const updateCampaignHandler = createUpdateCampaignHandler();
export const deleteCampaignHandler = createDeleteCampaignHandler();
export const scheduleCampaignHandler = createScheduleCampaignHandler();
export const cancelCampaignHandler = createCancelCampaignHandler();
export const previewCampaignHandler = createPreviewCampaignHandler();
export const sendCampaignHandler = createSendCampaignHandler();
export const listCampaignSendsHandler = createListCampaignSendsHandler();
