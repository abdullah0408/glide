import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { serverNodeRepository } from "../server-node/server-node.repository.js";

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

export const requireWorkerAuth: RequestHandler = async (
  request,
  response,
  next,
) => {
  const token = bearerToken(request.headers.authorization);
  const workerId = request.header("X-Glide-Worker-Id");

  if (!workerId) {
    response.status(401).json({ error: "Unknown worker" });
    return;
  }

  try {
    const node = await serverNodeRepository.findById(workerId);

    if (!node || !token || !safeEqual(node.workerApiToken, token)) {
      response.status(401).json({ error: "Invalid worker token" });
      return;
    }

    request.workerId = workerId;
    next();
  } catch (error) {
    next(error);
  }
};
