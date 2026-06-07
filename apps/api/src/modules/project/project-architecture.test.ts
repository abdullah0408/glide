import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_IMAGE_RETENTION_COUNT,
  DEFAULT_LOG_RETENTION_DAYS,
  DEFAULT_RELEASE_RETENTION_COUNT,
  defaultEnvironmentDefaults,
} from "./project-architecture.js";
import {
  classifyComposeService,
  defaultServiceInputForProject,
  isBuildStrategy,
} from "./project-service-planner.js";
import type {
  ProjectEnvironmentRecord,
  ProjectRecord,
  ProjectServiceRecord,
} from "./project.types.js";

const mocks = vi.hoisted(() => {
  const transactionQuery = vi.fn();
  return {
    transactionQuery,
    withTransaction: vi.fn(
      async (fn: (query: typeof transactionQuery) => unknown) =>
        fn(transactionQuery),
    ),
    query: vi.fn(),
  };
});

vi.mock("../../database/query.js", () => ({
  query: mocks.query,
  withTransaction: mocks.withTransaction,
}));

import { projectRepository } from "./project.repository.js";

function projectRow(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id: "project_1",
    name: "Test Project",
    kind: "git",
    repositoryUrl: "https://github.com/acme/web.git",
    branch: "main",
    rootDirectory: ".",
    buildCommand: "npm run build",
    startCommand: "npm run start",
    environmentVariables: "",
    port: 3000,
    domain: null,
    webhookSecret: "webhook_1",
    composeFile: "",
    templateSlug: null,
    defaultBuildServerId: null,
    defaultBuildServerName: null,
    defaultDeployServerId: null,
    defaultDeployServerName: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

function environmentRow(
  overrides: Partial<ProjectEnvironmentRecord> = {},
): ProjectEnvironmentRecord {
  return {
    id: "env_1",
    projectId: "project_1",
    name: "production",
    slug: "production",
    environmentVariables: "",
    releaseRetentionCount: DEFAULT_RELEASE_RETENTION_COUNT,
    imageRetentionCount: DEFAULT_IMAGE_RETENTION_COUNT,
    logRetentionDays: DEFAULT_LOG_RETENTION_DAYS,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

function serviceRow(
  overrides: Partial<ProjectServiceRecord> = {},
): ProjectServiceRecord {
  return {
    id: "svc_1",
    projectId: "project_1",
    name: "web",
    slug: "web",
    repositoryUrl: "https://github.com/acme/web.git",
    gitRef: "main",
    rootDirectory: ".",
    buildStrategy: "auto",
    dockerfilePath: null,
    composeServiceName: null,
    port: 3000,
    healthCheckPath: null,
    requiredForPromotion: true,
    isPublic: true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("defaultEnvironmentDefaults", () => {
  it("creates the default production environment retention settings", () => {
    expect(defaultEnvironmentDefaults()).toEqual({
      name: "production",
      slug: "production",
      environmentVariables: "",
      releaseRetentionCount: 3,
      imageRetentionCount: 5,
      logRetentionDays: 30,
    });
  });
});

describe("project service planning", () => {
  it("accepts known build strategies only", () => {
    expect(isBuildStrategy("dockerfile")).toBe(true);
    expect(isBuildStrategy("compose-service")).toBe(true);
    expect(isBuildStrategy("rails")).toBe(false);
  });

  it("creates a default web service from a git project input", () => {
    expect(
      defaultServiceInputForProject("project_1", {
        kind: "git",
        name: "Test Project",
        repositoryUrl: "https://github.com/acme/web.git",
        branch: "main",
        rootDirectory: "apps/web",
        buildCommand: "npm run build",
        startCommand: "npm run start",
        environmentVariables: "",
        port: 5173,
        domain: null,
        defaultBuildServerId: null,
        defaultDeployServerId: null,
      }),
    ).toMatchObject({
      projectId: "project_1",
      name: "web",
      slug: "web",
      repositoryUrl: "https://github.com/acme/web.git",
      gitRef: "main",
      rootDirectory: "apps/web",
      buildStrategy: "auto",
      port: 5173,
      requiredForPromotion: true,
      isPublic: true,
    });
  });

  it("blocks compose database services so they become marketplace resources", () => {
    expect(
      classifyComposeService({
        name: "postgres",
        image: "postgres:17-alpine",
      }),
    ).toEqual({
      importable: false,
      resourceKind: "postgres",
      reason:
        "postgres looks like a postgres resource. Use Marketplace resources for databases and stateful services.",
    });
  });
});

describe("projectRepository.createProject", () => {
  it("creates the project and default production environment in one transaction", async () => {
    mocks.transactionQuery
      .mockResolvedValueOnce([projectRow()])
      .mockResolvedValueOnce([environmentRow()])
      .mockResolvedValueOnce([serviceRow()]);

    const project = await projectRepository.createProject({
      kind: "git",
      name: "Test Project",
      repositoryUrl: "https://github.com/acme/web.git",
      branch: "main",
      rootDirectory: ".",
      buildCommand: "npm run build",
      startCommand: "npm run start",
      environmentVariables: "",
      port: 3000,
      domain: null,
      defaultBuildServerId: null,
      defaultDeployServerId: null,
    });

    expect(project.id).toBe("project_1");
    expect(mocks.withTransaction).toHaveBeenCalledOnce();
    expect(mocks.transactionQuery).toHaveBeenCalledTimes(3);

    const environmentCall = mocks.transactionQuery.mock.calls[1];
    expect(environmentCall?.[0]).toContain('INSERT INTO "ProjectEnvironment"');
    expect(environmentCall?.[1]).toEqual(
      expect.arrayContaining([
        "project_1",
        "production",
        "production",
        "",
        3,
        5,
        30,
      ]),
    );

    const serviceCall = mocks.transactionQuery.mock.calls[2];
    expect(serviceCall?.[0]).toContain('INSERT INTO "ProjectService"');
    expect(serviceCall?.[1]).toEqual(
      expect.arrayContaining([
        "project_1",
        "web",
        "web",
        "https://github.com/acme/web.git",
        "main",
        ".",
        "auto",
        3000,
        true,
      ]),
    );
  });
});

describe("projectRepository release model reads", () => {
  it("lists project environments in repository order", async () => {
    mocks.query.mockResolvedValueOnce([environmentRow()]);

    const environments =
      await projectRepository.findProjectEnvironments("project_1");

    expect(environments).toHaveLength(1);
    expect(environments[0]?.slug).toBe("production");
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM "ProjectEnvironment"'),
      ["project_1"],
    );
  });

  it("lists project services", async () => {
    mocks.query.mockResolvedValueOnce([serviceRow()]);

    const services = await projectRepository.findProjectServices("project_1");

    expect(services).toHaveLength(1);
    expect(services[0]?.slug).toBe("web");
    expect(mocks.query).toHaveBeenCalledWith(
      expect.stringContaining('FROM "ProjectService"'),
      ["project_1"],
    );
  });
});
