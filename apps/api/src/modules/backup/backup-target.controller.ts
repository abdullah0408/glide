import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { projectResourceService } from "../project/project-resource.service.js";
import {
  validateCreateBackupTarget,
  validateUpdateBackupTarget,
} from "../project/project-resource.validation.js";

type BackupTargetController = {
  list: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
};

export const backupTargetController: BackupTargetController = {
  list: async (_request, response, next) => {
    try {
      sendSuccess(response, await projectResourceService.listBackupTargets());
    } catch (error) {
      next(error);
    }
  },

  create: async (request, response, next) => {
    try {
      const validation = validateCreateBackupTarget(request.body);
      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const target = await projectResourceService.createBackupTarget(
        validation.data,
      );
      sendSuccess(response, target, 201);
    } catch (error) {
      next(error);
    }
  },

  update: async (request, response, next) => {
    try {
      const { id } = request.params;
      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const validation = validateUpdateBackupTarget(request.body);
      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const target = await projectResourceService.updateBackupTarget(
        id,
        validation.data,
      );
      if (!target) {
        response.status(404).json({ error: "Backup target not found" });
        return;
      }

      sendSuccess(response, target);
    } catch (error) {
      next(error);
    }
  },

  remove: async (request, response, next) => {
    try {
      const { id } = request.params;
      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const target = await projectResourceService.deleteBackupTarget(id);
      if (!target) {
        response.status(404).json({ error: "Backup target not found" });
        return;
      }

      sendSuccess(response, target);
    } catch (error) {
      next(error);
    }
  },
};
