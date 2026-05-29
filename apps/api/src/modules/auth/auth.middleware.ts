import type { RequestHandler } from "express";
import { isAllowedCorsOrigin } from "../../middlewares/cors.middleware.js";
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

function isUnsafeMethod(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method);
}

function hasTrustedOrigin(
  origin: string | undefined,
  host: string | undefined,
): boolean {
  return !origin || isAllowedCorsOrigin(origin, host);
}

export const requireAuth: RequestHandler = async (request, response, next) => {
  try {
    if (
      isUnsafeMethod(request.method) &&
      !hasTrustedOrigin(request.headers.origin, request.headers.host)
    ) {
      response.status(403).json({ error: "Untrusted request origin" });
      return;
    }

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
