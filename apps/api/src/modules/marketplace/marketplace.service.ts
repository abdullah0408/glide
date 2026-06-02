import type { MarketplaceTemplate, Project } from "@glide/shared";
import { env } from "../../config/env.js";
import { domainRepository } from "../domain/domain.repository.js";
import { projectRepository } from "../project/project.repository.js";
import { projectService } from "../project/project.service.js";
import {
  defaultDomainForProjectName,
  validateCreateComposeProject,
} from "../project/project.validation.js";
import type { User } from "../user/user.types.js";
import { marketplaceCatalog } from "./marketplace.catalog.js";
import {
  validateComposeAgainstTemplate,
  validateEnvAgainstTemplate,
} from "./marketplace.validation.js";
import type { InstallTemplateInput } from "./marketplace.types.js";

type InstallResult =
  | { ok: true; project: Project }
  | { ok: false; reason: "template_not_found" | "domain_exists"; message?: string }
  | { ok: false; reason: "validation"; message: string };

function primaryContainerPort(template: MarketplaceTemplate): number {
  return template.ports[0]?.container ?? 0;
}

export const marketplaceService = {
  list() {
    return marketplaceCatalog.list();
  },

  get(slug: string) {
    return marketplaceCatalog.get(slug);
  },

  async install(
    input: InstallTemplateInput,
    actor: User,
  ): Promise<InstallResult> {
    const template = marketplaceCatalog.get(input.templateSlug);

    if (!template) {
      return { ok: false, reason: "template_not_found" };
    }

    const composeFile = input.composeFile?.trim()
      ? input.composeFile
      : template.composeFile;

    const composeCheck = validateComposeAgainstTemplate(composeFile, template);
    if (!composeCheck.ok) {
      return { ok: false, reason: "validation", message: composeCheck.error };
    }

    const envCheck = validateEnvAgainstTemplate(
      input.environmentVariables ?? "",
      template,
    );
    if (!envCheck.ok) {
      return { ok: false, reason: "validation", message: envCheck.error };
    }

    const validation = validateCreateComposeProject(
      {
        name: input.name,
        domain:
          input.domain ??
          defaultDomainForProjectName(input.name, env.deploymentBaseDomain),
        environmentVariables: envCheck.merged,
        defaultDeployServerId: input.defaultDeployServerId ?? null,
      },
      {
        baseDomain: env.deploymentBaseDomain,
        composeFile,
        templateSlug: template.slug,
        primaryContainerPort: primaryContainerPort(template),
      },
    );

    if (!validation.success) {
      return { ok: false, reason: "validation", message: validation.error };
    }

    const [existingProject, existingDomain] = await Promise.all([
      projectRepository.findProjectByDomain(validation.data.domain),
      domainRepository.findByDomain(validation.data.domain),
    ]);

    if (existingProject || existingDomain) {
      return {
        ok: false,
        reason: "domain_exists",
        message: "Project domain already exists",
      };
    }

    const project = await projectService.createProject(validation.data, actor);

    if (!project) {
      return { ok: false, reason: "domain_exists" };
    }

    return { ok: true, project };
  },
};
