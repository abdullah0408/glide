import type { Request, RequestHandler, Response } from "express";
import { isAllowedCorsOrigin } from "../../middlewares/cors.middleware.js";
import { sendSuccess } from "../../utils/api-response.js";
import {
  checkRateLimit,
  clearRateLimit,
} from "./auth-rate-limit.js";
import { authService } from "./auth.service.js";
import {
  clearSessionCookie,
  getSessionToken,
  setSessionCookie,
} from "./session-cookie.js";
import {
  validateChangePassword,
  validateLogin,
  validateSetupRoot,
} from "./auth.validation.js";

type AuthController = {
  status: RequestHandler;
  setup: RequestHandler;
  login: RequestHandler;
  logout: RequestHandler;
  changePassword: RequestHandler;
};

function requestIp(request: Request): string {
  return request.ip || request.socket.remoteAddress || "unknown";
}

function rateLimitKey(request: Request, action: string, identity = ""): string {
  return `${action}:${requestIp(request)}:${identity}`;
}

function rejectUntrustedOrigin(request: Request, response: Response): boolean {
  const origin = request.headers.origin;

  if (!origin || isAllowedCorsOrigin(origin, request.headers.host)) {
    return false;
  }

  response.status(403).json({ error: "Untrusted request origin" });
  return true;
}

export const authController: AuthController = {
  status: async (request, response, next) => {
    try {
      const status = await authService.getStatus(getSessionToken(request));

      sendSuccess(response, status);
    } catch (error) {
      next(error);
    }
  },

  setup: async (request, response, next) => {
    try {
      if (rejectUntrustedOrigin(request, response)) {
        return;
      }

      const limitKey = rateLimitKey(request, "setup");
      const limit = checkRateLimit(limitKey, {
        maxAttempts: 5,
        windowMs: 15 * 60 * 1000,
      });

      if (!limit.allowed) {
        response
          .status(429)
          .setHeader("Retry-After", String(limit.retryAfterSeconds));
        response.json({ error: "Too many setup attempts" });
        return;
      }

      const validation = validateSetupRoot(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const user = await authService.setupRoot(validation.data);

      if (!user) {
        response.status(409).json({ error: "Root account already exists" });
        return;
      }

      clearRateLimit(limitKey);
      sendSuccess(response, user, 201);
    } catch (error) {
      next(error);
    }
  },

  login: async (request, response, next) => {
    try {
      if (rejectUntrustedOrigin(request, response)) {
        return;
      }

      const validation = validateLogin(request.body);

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const limitKey = rateLimitKey(
        request,
        "login",
        validation.data.email,
      );
      const limit = checkRateLimit(limitKey, {
        maxAttempts: 8,
        windowMs: 15 * 60 * 1000,
      });

      if (!limit.allowed) {
        response
          .status(429)
          .setHeader("Retry-After", String(limit.retryAfterSeconds));
        response.json({ error: "Too many login attempts" });
        return;
      }

      const result = await authService.login(validation.data);

      if (!result) {
        response.status(401).json({ error: "Invalid email or password" });
        return;
      }

      clearRateLimit(limitKey);
      setSessionCookie(request, response, result.token, result.expiresAt);
      sendSuccess(response, {
        user: result.user,
        expiresAt: result.expiresAt,
      });
    } catch (error) {
      next(error);
    }
  },

  logout: async (request, response, next) => {
    try {
      if (rejectUntrustedOrigin(request, response)) {
        return;
      }

      await authService.logout(getSessionToken(request));
      clearSessionCookie(request, response);
      sendSuccess(response, { ok: true });
    } catch (error) {
      next(error);
    }
  },

  changePassword: async (request, response, next) => {
    try {
      if (rejectUntrustedOrigin(request, response)) {
        return;
      }

      const token = getSessionToken(request);
      const session = await authService.getSession(token);

      if (!session) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      const validation = validateChangePassword(request.body, {
        email: session.user.email,
        name: session.user.name,
      });

      if (!validation.success) {
        response.status(400).json({ error: validation.error });
        return;
      }

      const limitKey = rateLimitKey(request, "password", session.user.id);
      const limit = checkRateLimit(limitKey, {
        maxAttempts: 5,
        windowMs: 15 * 60 * 1000,
      });

      if (!limit.allowed) {
        response
          .status(429)
          .setHeader("Retry-After", String(limit.retryAfterSeconds));
        response.json({ error: "Too many password change attempts" });
        return;
      }

      const result = await authService.changePassword(token, validation.data);

      if (result === "unauthorized") {
        clearSessionCookie(request, response);
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      if (result === "invalid_password") {
        response.status(401).json({ error: "Current password is incorrect" });
        return;
      }

      clearRateLimit(limitKey);
      setSessionCookie(request, response, result.token, result.expiresAt);
      sendSuccess(response, {
        user: result.user,
        expiresAt: result.expiresAt,
      });
    } catch (error) {
      next(error);
    }
  },
};
