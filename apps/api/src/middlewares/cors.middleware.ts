import type { RequestHandler } from "express";
import { env } from "../config/env.js";

function hostWithoutPort(host: string): string {
  if (host.startsWith("[")) {
    return host.slice(1, host.indexOf("]"));
  }

  return host.split(":")[0] ?? host;
}

function isLocalhost(hostname: string): boolean {
  return (
    hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1"
  );
}

export function isAllowedCorsOrigin(
  origin: string,
  requestHost: string | undefined,
): boolean {
  if (env.corsOrigins.includes(origin)) {
    return true;
  }

  let originUrl: URL;

  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }

  const apiHostname = requestHost ? hostWithoutPort(requestHost) : "";

  if (apiHostname && originUrl.hostname === apiHostname) {
    return true;
  }

  return isLocalhost(originUrl.hostname) && isLocalhost(apiHostname);
}

export const corsMiddleware: RequestHandler = (request, response, next) => {
  const origin = request.headers.origin;

  response.setHeader("Vary", "Origin");

  if (origin && isAllowedCorsOrigin(origin, request.headers.host)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Credentials", "true");
  }

  response.setHeader(
    "Access-Control-Allow-Methods",
    "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  );
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");

  next();
};

function isUnsafeMethod(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method);
}

export const requireTrustedOrigin: RequestHandler = (
  request,
  response,
  next,
) => {
  const origin = request.headers.origin;

  if (
    isUnsafeMethod(request.method) &&
    origin &&
    !isAllowedCorsOrigin(origin, request.headers.host)
  ) {
    response.status(403).json({ error: "Untrusted request origin" });
    return;
  }

  next();
};
