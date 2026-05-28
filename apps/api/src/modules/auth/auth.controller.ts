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
import type { SessionMetadata } from "./auth.types.js";

type AuthController = {
  status: RequestHandler;
  setup: RequestHandler;
  login: RequestHandler;
  logout: RequestHandler;
  changePassword: RequestHandler;
  listSessions: RequestHandler;
  revokeSession: RequestHandler;
};

function requestIp(request: Request): string {
  return request.ip || request.socket.remoteAddress || "unknown";
}

function rateLimitKey(request: Request, action: string, identity = ""): string {
  return `${action}:${requestIp(request)}:${identity}`;
}

function requestHeader(request: Request, name: string): string | null {
  const value = request.headers[name.toLowerCase()];

  if (Array.isArray(value)) {
    return value[0] ?? null;
  }

  return value ?? null;
}

function firstForwardedValue(value: string | null): string | null {
  return value?.split(",")[0]?.trim() || null;
}

function cleanHeaderValue(value: string | null): string | null {
  if (!value) {
    return null;
  }

  try {
    return decodeURIComponent(value).trim() || null;
  } catch {
    return value.trim() || null;
  }
}

function sessionMetadata(request: Request): SessionMetadata {
  const userAgent = request.get("user-agent") ?? null;
  const city = cleanHeaderValue(
    requestHeader(request, "x-vercel-ip-city") ??
      requestHeader(request, "cf-ipcity"),
  );
  const region = cleanHeaderValue(
    requestHeader(request, "x-vercel-ip-country-region") ??
      requestHeader(request, "cf-region"),
  );
  const country = cleanHeaderValue(
    requestHeader(request, "x-vercel-ip-country") ??
      requestHeader(request, "cf-ipcountry"),
  );
  const locationParts = [city, region, country].filter(Boolean);

  return {
    ipAddress:
      firstForwardedValue(requestHeader(request, "x-forwarded-for")) ??
      requestIp(request),
    userAgent,
    browser: parseBrowser(userAgent),
    os: parseOs(userAgent),
    device: parseDevice(userAgent),
    location: locationParts.length > 0 ? locationParts.join(", ") : null,
  };
}

function parseBrowser(userAgent: string | null): string | null {
  if (!userAgent) {
    return null;
  }

  const matchers: Array<[RegExp, string]> = [
    [/Edg\/([\d.]+)/, "Microsoft Edge"],
    [/OPR\/([\d.]+)/, "Opera"],
    [/Chrome\/([\d.]+)/, "Chrome"],
    [/Firefox\/([\d.]+)/, "Firefox"],
    [/Version\/([\d.]+).*Safari/, "Safari"],
  ];

  for (const [pattern, name] of matchers) {
    const match = userAgent.match(pattern);

    if (match?.[1]) {
      return `${name} ${majorVersion(match[1])}`;
    }
  }

  return "Unknown browser";
}

function parseOs(userAgent: string | null): string | null {
  if (!userAgent) {
    return null;
  }

  if (userAgent.includes("Windows NT 10")) return "Windows";
  if (userAgent.includes("Mac OS X")) return "macOS";
  if (userAgent.includes("Android")) return "Android";
  if (/iPhone|iPad|iPod/.test(userAgent)) return "iOS";
  if (userAgent.includes("Linux")) return "Linux";

  return "Unknown OS";
}

function parseDevice(userAgent: string | null): string | null {
  if (!userAgent) {
    return null;
  }

  if (/iPad|Tablet|Android(?!.*Mobile)/.test(userAgent)) return "Tablet";
  if (/Mobile|iPhone|Android/.test(userAgent)) return "Mobile";

  return "Desktop";
}

function majorVersion(version: string): string {
  return version.split(".")[0] ?? version;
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

      const result = await authService.login(
        validation.data,
        sessionMetadata(request),
      );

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

      const result = await authService.changePassword(
        token,
        validation.data,
        sessionMetadata(request),
      );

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

  listSessions: async (request, response, next) => {
    try {
      const sessions = await authService.listSessions(getSessionToken(request));

      if (!sessions) {
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      sendSuccess(response, sessions);
    } catch (error) {
      next(error);
    }
  },

  revokeSession: async (request, response, next) => {
    try {
      if (rejectUntrustedOrigin(request, response)) {
        return;
      }

      const sessionId =
        typeof request.params.sessionId === "string"
          ? request.params.sessionId.trim()
          : "";

      if (!sessionId) {
        response.status(400).json({ error: "Session id is required" });
        return;
      }

      const result = await authService.revokeSession(
        getSessionToken(request),
        sessionId,
      );

      if (result.status === "unauthorized") {
        clearSessionCookie(request, response);
        response.status(401).json({ error: "Authentication required" });
        return;
      }

      if (result.status === "not_found") {
        response.status(404).json({ error: "Session not found" });
        return;
      }

      if (result.isCurrent) {
        clearSessionCookie(request, response);
      }

      sendSuccess(response, { ok: true, isCurrent: result.isCurrent });
    } catch (error) {
      next(error);
    }
  },
};
