import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { userService } from "./user.service.js";
import { validateCreateUser, validateUpdateUser } from "./user.validation.js";

type UserController = {
  create: RequestHandler;
  getById: RequestHandler;
  getAll: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
};

function mutationErrorStatus(reason: string): number {
  switch (reason) {
    case "user_exists":
      return 409;
    case "user_not_found":
      return 404;
    case "forbidden":
    case "self_permission_change":
    case "admin_protected":
    case "escalation":
      return 403;
    default:
      return 400;
  }
}

function mutationErrorMessage(reason: string): string {
  switch (reason) {
    case "forbidden":
      return "Permission denied";
    case "self_permission_change":
      return "You cannot change your own permissions or delete yourself";
    case "admin_protected":
      return "The admin account is protected";
    case "escalation":
      return "You cannot assign permissions you do not have";
    case "user_exists":
      return "User already exists";
    case "user_not_found":
      return "User not found";
    default:
      return "User request failed";
  }
}

export const userController: UserController = {
  create: async (request, response, next) => {
    try {
      const actor = request.auth?.user;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const validation = validateCreateUser(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await userService.createUser(validation.data, actor);

      if (!result.ok) {
        response
          .status(mutationErrorStatus(result.reason))
          .json({ error: mutationErrorMessage(result.reason) });
        return;
      }

      sendSuccess(response, result.user, 201);
    } catch (error) {
      next(error);
    }
  },

  getById: async (request, response, next) => {
    try {
      const actor = request.auth?.user;
      const { id } = request.params;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const user = await userService.getUserById(id, actor);

      if (!user) {
        response.status(404).json({ error: "User not found" });
        return;
      }

      sendSuccess(response, user);
    } catch (error) {
      next(error);
    }
  },

  getAll: async (request, response, next) => {
    try {
      const actor = request.auth?.user;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const users = await userService.getUsers(actor);

      sendSuccess(response, users);
    } catch (error) {
      next(error);
    }
  },

  update: async (request, response, next) => {
    try {
      const actor = request.auth?.user;
      const { id } = request.params;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const validation = validateUpdateUser(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const result = await userService.updateUser(id, validation.data, actor);

      if (!result.ok) {
        response
          .status(mutationErrorStatus(result.reason))
          .json({ error: mutationErrorMessage(result.reason) });
        return;
      }

      sendSuccess(response, result.user);
    } catch (error) {
      next(error);
    }
  },

  remove: async (request, response, next) => {
    try {
      const actor = request.auth?.user;
      const { id } = request.params;

      if (!actor) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      if (!id) {
        response.status(400).json({ error: "id is required" });
        return;
      }

      const result = await userService.deleteUser(id, actor);

      if (!result.ok) {
        response
          .status(mutationErrorStatus(result.reason))
          .json({ error: mutationErrorMessage(result.reason) });
        return;
      }

      sendSuccess(response, result.user);
    } catch (error) {
      next(error);
    }
  },
};
