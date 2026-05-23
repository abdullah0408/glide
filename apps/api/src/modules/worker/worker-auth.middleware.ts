import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { env } from "../../config/env.js";

declare global {
  namespace Express {
    interface Request {
      workerId?: string;
    }
  }
}

function bearerToken(authorization: string | undefined): string | null {
  if (!authorization?.startsWith("Bearer ")) {
    return null;
  }

  return authorization.slice("Bearer ".length).trim();
}

function safeEqual(expected: string, received: string): boolean {
  if (!expected || !received) {
    return false;
  }

  const left = Buffer.from(expected);
  const right = Buffer.from(received);

  return left.length === right.length && timingSafeEqual(left, right);
}

export const requireWorkerAuth: RequestHandler = (request, response, next) => {
  if (!env.workerApiToken) {
    response.status(503).json({ error: "Worker API token is not configured" });
    return;
  }

  const token = bearerToken(request.headers.authorization);
  const workerId = request.header("X-Glide-Worker-Id");

  if (!token || !safeEqual(env.workerApiToken, token)) {
    response.status(401).json({ error: "Invalid worker token" });
    return;
  }

  if (!workerId || workerId !== env.workerId) {
    response.status(401).json({ error: "Unknown worker" });
    return;
  }

  request.workerId = workerId;
  next();
};
