import type { DeploymentStatus } from "@glide/shared";
import { env } from "./config.js";

type ApiResponse<T> = {
  success: boolean;
  data: T;
};

export type WorkerComposePort = {
  name: string;
  container: number;
};

export type GitJobManifest = {
  id: string;
  projectId: string;
  kind: "git";
  phase: "build" | "deploy" | "full";
  repositoryUrl: string;
  gitRef: string | null;
  rootDirectory: string;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
  imageTag: string | null;
  registry: WorkerRegistryConfig | null;
  cloneToken?: string;
  cloneTokenExpiresAt?: string;
};

export type ComposeJobManifest = {
  id: string;
  projectId: string;
  kind: "compose";
  phase: "deploy";
  composeFile: string;
  environmentVariables: string;
  ports: WorkerComposePort[];
};

export type JobManifest = GitJobManifest | ComposeJobManifest;

export type WorkerRegistryConfig = {
  host: string;
  username: string;
  password: string;
};

export type JobStatusPayload = {
  status: DeploymentStatus;
  commitSha?: string;
  imageTag?: string;
  containerName?: string;
  hostPort?: number;
  hostPorts?: number[];
  runtimeHost?: string;
  runtimePort?: number;
  resolvedCompose?: string;
  error?: string;
  finished?: boolean;
};

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function workerApiUrl(path: string): string {
  const base = env.apiUrl.replace(/\/+$/, "");
  const apiBase = base.endsWith("/api") ? base : `${base}/api`;

  return `${apiBase}/worker${path}`;
}

async function requestApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!env.workerApiToken) {
    throw new Error("GLIDE_WORKER_API_TOKEN is required");
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${env.workerApiToken}`);
  headers.set("X-Glide-Worker-Id", env.workerId);

  const response = await fetch(workerApiUrl(path), {
    ...init,
    headers,
    signal: AbortSignal.timeout(env.workerApiRequestTimeoutMs),
  });

  if (!response.ok) {
    const details = await response.text().catch(() => "");
    throw new ApiClientError(
      `Worker API request failed: ${response.status}${
        details ? ` ${details}` : ""
      }`,
      response.status,
    );
  }

  const payload = (await response.json()) as ApiResponse<T>;
  return payload.data;
}

export const apiClient = {
  fetchJobManifest(jobId: string): Promise<JobManifest> {
    return requestApi<JobManifest>(`/jobs/${encodeURIComponent(jobId)}`);
  },

  async updateJobStatus(
    jobId: string,
    payload: JobStatusPayload,
  ): Promise<void> {
    await requestApi<{ accepted: boolean }>(
      `/jobs/${encodeURIComponent(jobId)}/status`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
  },

  async appendJobLog(jobId: string, chunk: string): Promise<void> {
    if (!chunk) {
      return;
    }

    await requestApi<{ accepted: boolean }>(
      `/jobs/${encodeURIComponent(jobId)}/logs`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ chunk }),
      },
    );
  },

  async isJobCancelled(jobId: string): Promise<boolean> {
    const result = await requestApi<{ cancelled: boolean }>(
      `/jobs/${encodeURIComponent(jobId)}/cancellation`,
    );
    return result.cancelled;
  },

  async sendHeartbeat(): Promise<void> {
    await requestApi<unknown>("/heartbeat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        version: env.workerVersion,
        capabilities: ["build", "deploy", "swarm", "caddy", "registry"],
      }),
    });
  },
};
