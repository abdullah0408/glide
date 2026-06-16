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

export type ServiceReleaseJobManifest = {
  id: string;
  releaseGroupId: string;
  projectId: string;
  environmentId: string;
  projectServiceId: string;
  kind: "service_release";
  phase: "build" | "deploy" | "full";
  buildStrategy: "auto" | "dockerfile" | "compose-service" | "nixpacks" | "buildpack";
  repositoryUrl: string;
  gitRef: string | null;
  rootDirectory: string;
  dockerfilePath: string | null;
  composeServiceName: string | null;
  buildCommand: string;
  startCommand: string;
  environmentVariables: string;
  port: number;
  healthCheckPath: string | null;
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

export type JobManifest =
  | GitJobManifest
  | ComposeJobManifest
  | ServiceReleaseJobManifest;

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

export type ServiceReleaseStatusPayload = {
  status:
    | "queued"
    | "building"
    | "build_failed"
    | "deploying"
    | "health_checking"
    | "healthy"
    | "failed"
    | "running"
    | "stopped";
  commitSha?: string;
  imageTag?: string;
  swarmServiceName?: string;
  runtimeHost?: string;
  runtimePort?: number;
  hostPort?: number;
  previewDomain?: string;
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
  async fetchJobManifest(jobId: string): Promise<JobManifest> {
    try {
      return await requestApi<JobManifest>(`/jobs/${encodeURIComponent(jobId)}`);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 404) {
        return this.fetchServiceReleaseManifest(jobId);
      }

      throw error;
    }
  },

  fetchServiceReleaseManifest(
    serviceReleaseId: string,
  ): Promise<ServiceReleaseJobManifest> {
    return requestApi<ServiceReleaseJobManifest>(
      `/service-releases/${encodeURIComponent(serviceReleaseId)}`,
    );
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

  async updateServiceReleaseStatus(
    serviceReleaseId: string,
    payload: ServiceReleaseStatusPayload,
  ): Promise<void> {
    await requestApi<{ accepted: boolean }>(
      `/service-releases/${encodeURIComponent(serviceReleaseId)}/status`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
  },

  async appendServiceReleaseLog(
    serviceReleaseId: string,
    chunk: string,
  ): Promise<void> {
    if (!chunk) {
      return;
    }

    await requestApi<{ accepted: boolean }>(
      `/service-releases/${encodeURIComponent(serviceReleaseId)}/logs`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ chunk }),
      },
    );
  },

  async reportServiceReleaseHealth(
    serviceReleaseId: string,
    payload: { healthy: boolean; error?: string },
  ): Promise<void> {
    await requestApi<{ accepted: boolean }>(
      `/service-releases/${encodeURIComponent(serviceReleaseId)}/health`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      },
    );
  },

  async isJobCancelled(jobId: string): Promise<boolean> {
    const result = await requestApi<{ cancelled: boolean }>(
      `/jobs/${encodeURIComponent(jobId)}/cancellation`,
    );
    return result.cancelled;
  },

  async isServiceReleaseCancelled(serviceReleaseId: string): Promise<boolean> {
    const result = await requestApi<{ cancelled: boolean }>(
      `/service-releases/${encodeURIComponent(serviceReleaseId)}/cancellation`,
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
