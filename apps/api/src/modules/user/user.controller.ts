import type { RequestHandler } from "express";
import { sendSuccess } from "../../utils/api-response.js";
import { userService } from "./user.service.js";

type UserController = {
  create: RequestHandler;
  getById: RequestHandler;
  getAll: RequestHandler;
};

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
      const users = await userService.getUsers();

      sendSuccess(response, users);
    } catch (error) {
      next(error);
    }
  }
};
