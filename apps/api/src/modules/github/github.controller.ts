import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { githubService } from "./github.service.js";
import {
  validateConnectorConnection,
  validateUpdateGithubSettings,
} from "./github.validation.js";

type GithubController = {
  getSettings: RequestHandler;
  updateSettings: RequestHandler;
  test: RequestHandler;
  getRepos: RequestHandler;
  getConnectUrl: RequestHandler;
  saveConnection: RequestHandler;
  deleteConnection: RequestHandler;
};

function errorStatus(error: unknown): number {
  const message = error instanceof Error ? error.message : "";

  if (
    message.includes("not configured") ||
    message.includes("not connected") ||
    message.includes("required") ||
    message.includes("Invalid") ||
    message.includes("Expired") ||
    message.includes("HTTPS")
  ) {
    return 400;
  }

  return 502;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "GitHub request failed";
}

export const githubController: GithubController = {
  getSettings: async (_request, response, next) => {
    try {
      sendSuccess(response, await githubService.getSettings());
    } catch (error) {
      next(error);
    }
  },

  updateSettings: async (request, response, next) => {
    try {
      const validation = validateUpdateGithubSettings(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      sendSuccess(response, await githubService.updateSettings(validation.data));
    } catch (error) {
      response.status(errorStatus(error)).json({ error: errorMessage(error) });
    }
  },

  test: async (_request, response) => {
    try {
      sendSuccess(response, await githubService.test());
    } catch (error) {
      response.status(errorStatus(error)).json({ error: errorMessage(error) });
    }
  },

  getRepos: async (_request, response) => {
    try {
      sendSuccess(response, await githubService.listRepositories());
    } catch (error) {
      response.status(errorStatus(error)).json({ error: errorMessage(error) });
    }
  },

  getConnectUrl: async (request, response) => {
    try {
      const origin = request.get("origin");
      const host = request.get("host");

      sendSuccess(
        response,
        await githubService.buildConnectUrl({
          protocol: request.protocol,
          ...(origin ? { origin } : {}),
          ...(host ? { host } : {}),
        }),
      );
    } catch (error) {
      response.status(errorStatus(error)).json({ error: errorMessage(error) });
    }
  },

  saveConnection: async (request, response) => {
    const validation = validateConnectorConnection(request.body);

    if (!validation.success) {
      response.status(400).json({ error: validation.error });
      return;
    }

    try {
      sendSuccess(
        response,
        await githubService.saveConnectorConnection(validation.data),
      );
    } catch (error) {
      response.status(errorStatus(error)).json({ error: errorMessage(error) });
    }
  },

  deleteConnection: async (_request, response) => {
    try {
      sendSuccess(response, await githubService.disconnectConnector());
    } catch (error) {
      response.status(errorStatus(error)).json({ error: errorMessage(error) });
    }
  },
};
