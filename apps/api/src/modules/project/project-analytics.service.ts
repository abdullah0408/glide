import fs from "node:fs/promises";
import { caddyService } from "../domain/caddy.service.js";
import { projectRepository } from "./project.repository.js";

export type ProjectRequestAnalyticsEntry = {
  host: string;
  path: string;
  status: number | null;
  latency: number | null;
  ip: string | null;
  userAgent: string | null;
  timestamp: string;
};

type CaddyAccessLog = {
  ts?: unknown;
  request?: {
    host?: unknown;
    uri?: unknown;
    remote_ip?: unknown;
    client_ip?: unknown;
    headers?: Record<string, unknown>;
  };
  status?: unknown;
  duration?: unknown;
};

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function firstHeader(headers: Record<string, unknown> | undefined, name: string) {
  const value = headers?.[name];

  if (Array.isArray(value)) {
    return stringValue(value[0]);
  }

  return stringValue(value);
}

function timestampValue(value: unknown): string {
  const seconds = numberValue(value);

  if (!seconds) {
    return new Date().toISOString();
  }

  return new Date(seconds * 1000).toISOString();
}

function parseEntry(line: string): ProjectRequestAnalyticsEntry | null {
  try {
    const entry = JSON.parse(line) as CaddyAccessLog;
    const request = entry.request;
    const uri = stringValue(request?.uri) ?? "/";
    const path = new URL(uri, "http://glide.local").pathname;

    return {
      host: stringValue(request?.host) ?? "unknown",
      path,
      status: numberValue(entry.status),
      latency: numberValue(entry.duration),
      ip:
        stringValue(request?.client_ip) ??
        stringValue(request?.remote_ip) ??
        null,
      userAgent: firstHeader(request?.headers, "User-Agent"),
      timestamp: timestampValue(entry.ts),
    };
  } catch {
    return null;
  }
}

function limitFromInput(value: unknown): number {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return 100;
  }

  return Math.min(Math.max(Math.trunc(parsed), 1), 500);
}

export const projectAnalyticsService = {
  async getRequestLogs(
    projectId: string,
    limitInput: unknown,
  ): Promise<ProjectRequestAnalyticsEntry[] | null> {
    const project = await projectRepository.findProjectById(projectId);

    if (!project) {
      return null;
    }

    const limit = limitFromInput(limitInput);
    const logPath = caddyService.accessLogPath(project.id);

    try {
      const content = await fs.readFile(logPath, "utf8");
      const lines = content.split("\n").filter(Boolean).slice(-limit);

      return lines
        .map(parseEntry)
        .filter((entry): entry is ProjectRequestAnalyticsEntry =>
          Boolean(entry),
        )
        .reverse();
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return [];
      }

      throw error;
    }
  },
};
