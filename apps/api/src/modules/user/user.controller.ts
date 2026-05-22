import type { Request, RequestHandler } from "express";
import { authService } from "../auth/auth.service.js";
import { getSessionToken } from "../auth/session-cookie.js";
import { sendSuccess } from "../../utils/api-response.js";
import { userService } from "./user.service.js";

type UserController = {
  create: RequestHandler;
  getById: RequestHandler;
  getAll: RequestHandler;
};

async function requireAdmin(request: Request) {
  const session = await authService.getSession(getSessionToken(request));

  if (session?.user.role !== "admin") {
    return null;
  }

  return session.user;
}

export const userController: UserController = {
  create: async (_request, response, next) => {
    try {
      response.status(403).json({
        error: "User creation is handled by the root setup flow"
      });
    } catch (error) {
      next(error);
    }
  },

  getById: async (request, response, next) => {
    try {
      const currentUser = await requireAdmin(request);

      if (!currentUser) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const { id } = request.params;

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const user = await userService.getUserById(id);

      if (!user) {
        response.status(404).json({ error: "User not found" });
        return;
      }

      sendSuccess(response, user);
    } catch (error) {
      next(error);
    }
  },

  getAll: async (_request, response, next) => {
    try {
      const currentUser = await requireAdmin(_request);

      if (!currentUser) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const users = await userService.getUsers();

      sendSuccess(response, users);
    } catch (error) {
      next(error);
    }
  }
};
