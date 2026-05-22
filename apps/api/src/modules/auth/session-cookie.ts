import type { Request, Response } from "express";

export const SESSION_COOKIE_NAME = "glide_session";

function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers["x-forwarded-proto"];

  if (typeof forwardedProto === "string") {
    return forwardedProto.split(",")[0]?.trim() === "https";
  }

  if (Array.isArray(forwardedProto)) {
    return forwardedProto[0]?.split(",")[0]?.trim() === "https";
  }

  return request.secure;
}

function serializeCookie(
  name: string,
  value: string,
  options: {
    expires: Date;
    maxAgeSeconds: number;
    secure: boolean;
  },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Priority=High",
    `Expires=${options.expires.toUTCString()}`,
    `Max-Age=${options.maxAgeSeconds}`,
  ];

  if (options.secure) {
    parts.push("Secure");
  }

  return parts.join("; ");
}

export function getSessionToken(request: Request): string | null {
  const cookieHeader = request.headers.cookie;

  if (!cookieHeader) {
    return null;
  }

  for (const cookie of cookieHeader.split(";")) {
    const [name, ...valueParts] = cookie.trim().split("=");

    if (name !== SESSION_COOKIE_NAME) {
      continue;
    }

    const value = valueParts.join("=");

    if (!value) {
      return null;
    }

    try {
      return decodeURIComponent(value);
    } catch {
      return null;
    }
  }

  return null;
}

export function setSessionCookie(
  request: Request,
  response: Response,
  token: string,
  expiresAt: Date,
): void {
  response.setHeader(
    "Set-Cookie",
    serializeCookie(SESSION_COOKIE_NAME, token, {
      expires: expiresAt,
      maxAgeSeconds: Math.max(
        0,
        Math.floor((expiresAt.getTime() - Date.now()) / 1000),
      ),
      secure: isHttpsRequest(request),
    }),
  );
}

export function clearSessionCookie(
  request: Request,
  response: Response,
): void {
  response.setHeader(
    "Set-Cookie",
    serializeCookie(SESSION_COOKIE_NAME, "", {
      expires: new Date(0),
      maxAgeSeconds: 0,
      secure: isHttpsRequest(request),
    }),
  );
}
