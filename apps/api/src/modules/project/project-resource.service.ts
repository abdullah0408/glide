import { projectRepository } from "./project.repository.js";
import { projectResourceRepository } from "./project-resource.repository.js";
import type {
  CreateBackupPolicyInput,
  CreateBackupTargetInput,
  CreateResourceInput,
  UpdateBackupPolicyInput,
  UpdateBackupTargetInput,
  UpdateResourceInput,
} from "./project-resource.validation.js";
import type {
  BackupPolicyRecord,
  BackupRunRecord,
  BackupTargetRecord,
  MarketplaceResourceRecord,
} from "./project.types.js";

type ResourceResult =
  | { ok: true; resource: MarketplaceResourceRecord }
  | { ok: false; reason: "environment_not_found" | "resource_not_found" | "resource_exists" };

type PolicyResult =
  | { ok: true; policy: BackupPolicyRecord }
  | { ok: false; reason: "resource_not_found" | "policy_not_found" };

function isUniqueViolation(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "23505"
  );
}

function maskConfig(config: string): string {
  try {
    const parsed = JSON.parse(config) as Record<string, unknown>;
    const masked = Object.fromEntries(
      Object.entries(parsed).map(([key, value]) => [
        key,
        /(password|secret|token|accessKey|privateKey|credential)/i.test(key)
          ? "[masked]"
          : value,
      ]),
    );
    return JSON.stringify(masked);
  } catch {
    return "{}";
  }
}

function maskResource(
  resource: MarketplaceResourceRecord,
): MarketplaceResourceRecord {
  return { ...resource, config: maskConfig(resource.config) };
}

function maskTarget(target: BackupTargetRecord): BackupTargetRecord {
  return { ...target, config: maskConfig(target.config) };
}

export const projectResourceService = {
  async listResources(
    projectId: string,
    environmentId: string,
  ): Promise<MarketplaceResourceRecord[] | null> {
    const environment = await projectRepository.findProjectEnvironmentById(
      projectId,
      environmentId,
    );

    if (!environment) return null;

    const resources = await projectResourceRepository.listResources(
      projectId,
      environmentId,
    );
    return resources.map(maskResource);
  },

  async createResource(
    projectId: string,
    environmentId: string,
    input: CreateResourceInput,
  ): Promise<ResourceResult> {
    const environment = await projectRepository.findProjectEnvironmentById(
      projectId,
      environmentId,
    );

    if (!environment) return { ok: false, reason: "environment_not_found" };

    try {
      const resource = await projectResourceRepository.createResource(
        projectId,
        environmentId,
        input,
      );
      return { ok: true, resource: maskResource(resource) };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { ok: false, reason: "resource_exists" };
      }
      throw error;
    }
  },

  async updateResource(
    projectId: string,
    environmentId: string,
    resourceId: string,
    input: UpdateResourceInput,
  ): Promise<ResourceResult> {
    const resource = await projectResourceRepository.updateResource(
      projectId,
      environmentId,
      resourceId,
      input,
    );

    if (!resource) return { ok: false, reason: "resource_not_found" };
    return { ok: true, resource: maskResource(resource) };
  },

  async deleteResource(
    projectId: string,
    environmentId: string,
    resourceId: string,
  ): Promise<ResourceResult> {
    const resource = await projectResourceRepository.deleteResource(
      projectId,
      environmentId,
      resourceId,
    );

    if (!resource) return { ok: false, reason: "resource_not_found" };
    return { ok: true, resource: maskResource(resource) };
  },

  async listBackupTargets(): Promise<BackupTargetRecord[]> {
    const targets = await projectResourceRepository.listBackupTargets();
    return targets.map(maskTarget);
  },

  async createBackupTarget(
    input: CreateBackupTargetInput,
  ): Promise<BackupTargetRecord> {
    const target = await projectResourceRepository.createBackupTarget(input);
    return maskTarget(target);
  },

  async updateBackupTarget(
    id: string,
    input: UpdateBackupTargetInput,
  ): Promise<BackupTargetRecord | null> {
    const target = await projectResourceRepository.updateBackupTarget(id, input);
    return target ? maskTarget(target) : null;
  },

  async deleteBackupTarget(id: string): Promise<BackupTargetRecord | null> {
    const target = await projectResourceRepository.deleteBackupTarget(id);
    return target ? maskTarget(target) : null;
  },

  async listBackupPolicies(
    projectId: string,
    environmentId: string,
    resourceId: string,
  ): Promise<BackupPolicyRecord[] | null> {
    const resource = await projectResourceRepository.findResource(
      projectId,
      environmentId,
      resourceId,
    );

    if (!resource) return null;
    return projectResourceRepository.listBackupPolicies(resourceId);
  },

  async createBackupPolicy(
    projectId: string,
    environmentId: string,
    resourceId: string,
    input: CreateBackupPolicyInput,
  ): Promise<PolicyResult> {
    const resource = await projectResourceRepository.findResource(
      projectId,
      environmentId,
      resourceId,
    );

    if (!resource) return { ok: false, reason: "resource_not_found" };

    const policy = await projectResourceRepository.createBackupPolicy(
      resourceId,
      input,
    );
    return { ok: true, policy };
  },

  async updateBackupPolicy(
    projectId: string,
    environmentId: string,
    resourceId: string,
    policyId: string,
    input: UpdateBackupPolicyInput,
  ): Promise<PolicyResult> {
    const resource = await projectResourceRepository.findResource(
      projectId,
      environmentId,
      resourceId,
    );

    if (!resource) return { ok: false, reason: "resource_not_found" };

    const policy = await projectResourceRepository.updateBackupPolicy(
      resourceId,
      policyId,
      input,
    );
    if (!policy) return { ok: false, reason: "policy_not_found" };
    return { ok: true, policy };
  },

  async createBackupRun(
    projectId: string,
    environmentId: string,
    resourceId: string,
    policyId: string,
  ): Promise<BackupRunRecord | null> {
    const policy = await this.updateBackupPolicy(
      projectId,
      environmentId,
      resourceId,
      policyId,
      {},
    );
    if (!policy.ok) return null;
    return projectResourceRepository.createBackupRun(policyId);
  },

  async listBackupRuns(
    projectId: string,
    environmentId: string,
    resourceId: string,
    policyId: string,
  ): Promise<BackupRunRecord[] | null> {
    const policy = await this.updateBackupPolicy(
      projectId,
      environmentId,
      resourceId,
      policyId,
      {},
    );
    if (!policy.ok) return null;
    return projectResourceRepository.listBackupRuns(policyId);
  },
};
