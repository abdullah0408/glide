import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_IMAGE_RETENTION_COUNT,
  DEFAULT_LOG_RETENTION_DAYS,
  DEFAULT_RELEASE_RETENTION_COUNT,
  defaultEnvironmentDefaults,
} from "./project-architecture.js";
import type { ProjectEnvironmentRecord, ProjectRecord } from "./project.types.js";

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

describe("projectRepository.createProject", () => {
  it("creates the project and default production environment in one transaction", async () => {
    mocks.transactionQuery
      .mockResolvedValueOnce([projectRow()])
      .mockResolvedValueOnce([environmentRow()]);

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
    expect(mocks.transactionQuery).toHaveBeenCalledTimes(2);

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
  });
});
