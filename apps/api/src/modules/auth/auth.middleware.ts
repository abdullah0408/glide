import type { RequestHandler } from "express";
import { authService } from "./auth.service.js";
import type { AuthSession } from "./auth.types.js";
import { isSuperAdmin } from "./permissions.js";
import { getSessionToken } from "./session-cookie.js";

declare global {
  namespace Express {
    interface Request {
      auth?: AuthSession;
    }
  }
}

export const requireAuth: RequestHandler = async (request, response, next) => {
  try {
    const session = await authService.getSession(getSessionToken(request));

    if (!session) {
      response.status(401).json({ error: "Authentication required" });
      return;
    }

    request.auth = session;
    next();
  } catch (error) {
    next(error);
  }
};

export const requireAdmin: RequestHandler = (request, response, next) => {
  if (!isSuperAdmin(request.auth?.user)) {
    response.status(403).json({ error: "Admin access required" });
    return;
  }

  next();
};
