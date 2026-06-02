import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Request, RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { serverNodeService } from "./server-node.service.js";
import {
  validateRegisterServerNode,
  validateUpdateServerNode,
} from "./server-node.validation.js";

type ServerNodeController = {
  addServerScript: RequestHandler;
  createRegistrationToken: RequestHandler;
  list: RequestHandler;
  register: RequestHandler;
  remove: RequestHandler;
  test: RequestHandler;
  update: RequestHandler;
};

function apiUrlFromRequest(request: Request): string {
  const forwardedProto = request.header("x-forwarded-proto");
  const protocol = forwardedProto?.split(",")[0]?.trim() || request.protocol;
  const host = request.get("host") ?? `localhost:${request.socket.localPort}`;
  return `${protocol}://${host}`;
}

function scriptPath(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(currentDir, "../../../../../scripts/addserver.sh");
}

export const serverNodeController: ServerNodeController = {
  addServerScript: async (_request, response, next) => {
    try {
      response.type("text/x-shellscript").send(await fs.readFile(scriptPath()));
    } catch (error) {
      next(error);
    }
  },

  createRegistrationToken: async (request, response, next) => {
    try {
      const body = request.body as {
        apiUrl?: unknown;
        workerImage?: unknown;
      };
      const apiUrl =
        typeof body?.apiUrl === "string" && body.apiUrl.trim()
          ? body.apiUrl.trim()
          : apiUrlFromRequest(request);
      const workerImage =
        typeof body?.workerImage === "string" && body.workerImage.trim()
          ? body.workerImage.trim()
          : undefined;

      sendSuccess(
        response,
        await serverNodeService.createRegistrationToken({
          apiUrl,
          ...(workerImage ? { workerImage } : {}),
        }),
        201,
      );
    } catch (error) {
      next(error);
    }
  },

  list: async (_request, response, next) => {
    try {
      sendSuccess(response, await serverNodeService.list());
    } catch (error) {
      next(error);
    }
  },

  register: async (request, response, next) => {
    try {
      const validation = validateRegisterServerNode(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await serverNodeService.register(validation.data);

      if (!result.ok) {
        response.status(401).json({ error: "Registration token is invalid" });
        return;
      }

      sendSuccess(
        response,
        {
          node: result.node,
          workerId: result.workerId,
          workerSigningSecret: result.workerSigningSecret,
          workerApiToken: result.workerApiToken,
        },
        201,
      );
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

      const deleted = await serverNodeService.delete(id);

      if (!deleted) {
        response.status(404).json({ error: "Server node not found" });
        return;
      }

      sendSuccess(response, deleted);
    } catch (error) {
      next(error);
    }
  },

  test: async (request, response, next) => {
    try {
      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const result = await serverNodeService.testConnection(id);

      if (!result) {
        response.status(404).json({ error: "Server node not found" });
        return;
      }

      sendSuccess(response, result);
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

      const validation = validateUpdateServerNode(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const updated = await serverNodeService.update(id, validation.data);

      if (!updated) {
        response.status(404).json({ error: "Server node not found" });
        return;
      }

      sendSuccess(response, updated);
    } catch (error) {
      next(error);
    }
  },
};
