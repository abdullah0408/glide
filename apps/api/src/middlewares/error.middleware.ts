import type { ErrorRequestHandler } from "express";
import { logger } from "../config/logger.js";

export const errorMiddleware: ErrorRequestHandler = (
  error,
  _request,
  response,
  _next
) => {
  logger.error("request failed", { error });

  const status =
    error &&
    typeof error === "object" &&
    "statusCode" in error &&
    typeof error.statusCode === "number"
      ? error.statusCode
      : 500;

  response.status(status).json({
    error:
      status === 500
        ? "Internal server error"
        : error instanceof Error
          ? error.message
          : "Request failed"
  });
};
