import { type Request, type Response, type NextFunction } from 'express';
import { programsService as defaultService, type ProgramsService } from './service.js';
import { listProgramsQuerySchema } from './schemas.js';

export function createListProgramsHandler(service: ProgramsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = listProgramsQuerySchema.parse(req.query);
      const result = await service.listPrograms(query);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export function createGetProgramHandler(service: ProgramsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const program = await service.getProgram(req.params.id as string);
      res.status(200).json({ data: program });
    } catch (error) {
      next(error);
    }
  };
}

export function createCreateProgramHandler(service: ProgramsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const program = await service.createProgram(req.body);
      res.status(201).json({ data: program });
    } catch (error) {
      next(error);
    }
  };
}

export function createUpdateProgramHandler(service: ProgramsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const program = await service.updateProgram(req.params.id as string, req.body);
      res.status(200).json({ data: program });
    } catch (error) {
      next(error);
    }
  };
}

export function createPublishProgramHandler(service: ProgramsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const program = await service.publishProgram(req.params.id as string);
      res.status(200).json({ data: program });
    } catch (error) {
      next(error);
    }
  };
}

export function createArchiveProgramHandler(service: ProgramsService = defaultService) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const program = await service.archiveProgram(req.params.id as string);
      res.status(200).json({ data: program });
    } catch (error) {
      next(error);
    }
  };
}

export const listProgramsHandler = createListProgramsHandler();
export const getProgramHandler = createGetProgramHandler();
export const createProgramHandler = createCreateProgramHandler();
export const updateProgramHandler = createUpdateProgramHandler();
export const publishProgramHandler = createPublishProgramHandler();
export const archiveProgramHandler = createArchiveProgramHandler();
