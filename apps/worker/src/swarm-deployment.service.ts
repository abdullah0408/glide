import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type SwarmServiceReleaseInput = {
  projectId: string;
  environmentSlug: string;
  serviceSlug: string;
  releaseGroupId: string;
  serviceReleaseId: string;
  imageTag: string;
  environmentVariables: string[];
  port: number | null;
  network: string;
  replicas: number;
};

export type SwarmServicePlan = {
  serviceName: string;
  targetHost: string;
  targetPort: number | null;
  args: string[];
};

function safeDockerName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-");
}

function boundedName(parts: string[]): string {
  const name = parts
    .map(safeDockerName)
    .filter(Boolean)
    .join("-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

  return name.length <= 63 ? name : name.slice(0, 63).replace(/-+$/g, "");
}

export function swarmServiceName(input: {
  projectId: string;
  environmentSlug: string;
  serviceSlug: string;
  serviceReleaseId: string;
}): string {
  return boundedName([
    "glide",
    input.projectId,
    input.environmentSlug,
    input.serviceSlug,
    input.serviceReleaseId,
  ]);
}

export function createSwarmServicePlan(
  input: SwarmServiceReleaseInput,
): SwarmServicePlan {
  const serviceName = swarmServiceName(input);
  const args = [
    "service",
    "create",
    "--detach=true",
    "--name",
    serviceName,
    "--label",
    `glide.project-id=${input.projectId}`,
    "--label",
    `glide.release-group-id=${input.releaseGroupId}`,
    "--label",
    `glide.service-release-id=${input.serviceReleaseId}`,
    "--network",
    input.network,
    "--replicas",
    String(input.replicas),
    "--with-registry-auth",
  ];

  for (const entry of input.environmentVariables) {
    args.push("--env", entry);
  }

  args.push(input.imageTag);

  return {
    serviceName,
    targetHost: serviceName,
    targetPort: input.port,
    args,
  };
}

export const swarmDeploymentService = {
  createPlan: createSwarmServicePlan,

  async createService(input: SwarmServiceReleaseInput): Promise<SwarmServicePlan> {
    const plan = createSwarmServicePlan(input);
    await execFileAsync("docker", plan.args, {
      timeout: 1000 * 60 * 5,
      maxBuffer: 1024 * 1024 * 10,
    });
    return plan;
  },
};
