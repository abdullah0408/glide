import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { User } from "../user/user.types.js";

vi.mock("../../config/env.js", () => ({
  env: {
    deploymentBaseDomain: "example.com",
    githubWebhookSecret: "wh_secret",
  },
}));

vi.mock("./project.service.js", () => ({
  projectService: {
    createProject: vi.fn(),
    getProjects: vi.fn(),
    getProjectById: vi.fn(),
    getProjectEnvironments: vi.fn(),
    getProjectServices: vi.fn(),
    getDeployments: vi.fn(),
    getDeployment: vi.fn(),
    deployProject: vi.fn(),
    deployProjectFromWebhook: vi.fn(),
    rollbackProject: vi.fn(),
    cancelDeployment: vi.fn(),
    deleteProject: vi.fn(),
    updateProject: vi.fn(),
    addDomainToProject: vi.fn(),
  },
}));

vi.mock("./project-detection.service.js", () => ({
  ProjectDetectionError: class ProjectDetectionError extends Error {
    statusCode: number;
    constructor(message: string, statusCode: number) {
      super(message);
      this.statusCode = statusCode;
    }
  },
  projectDetectionService: {
    detectFramework: vi.fn(),
  },
}));

vi.mock("./project-analytics.service.js", () => ({
  projectAnalyticsService: {
    getRequestLogs: vi.fn(),
  },
}));

import { projectController } from "./project.controller.js";
import { projectService } from "./project.service.js";
import { projectDetectionService } from "./project-detection.service.js";
import { projectAnalyticsService } from "./project-analytics.service.js";

const service = vi.mocked(projectService);
const detection = vi.mocked(projectDetectionService);
const analytics = vi.mocked(projectAnalyticsService);

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "u1",
    name: "Test",
    email: "t@test.com",
    avatar: null,
    role: "admin",
    permissions: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function fakeReq(
  opts: {
    body?: unknown;
    params?: Record<string, string>;
    query?: Record<string, string>;
    headers?: Record<string, string>;
    auth?: { user: User } | null;
  } = {},
) {
  const headers = opts.headers ?? {};
  return {
    body: opts.body,
    params: opts.params ?? {},
    query: opts.query ?? {},
    auth: "auth" in opts ? opts.auth : { user: makeUser() },
    header: (name: string) => headers[name.toLowerCase()],
    get: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
}

function fakeRes() {
  const res: Record<string, unknown> = {};
  res.statusCode = 200;
  res.body = undefined;
  res.status = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = vi.fn((payload: unknown) => {
    res.body = payload;
    return res;
  });
  return res as unknown as Response & { statusCode: number; body: any };
}

const next = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

describe("detectFramework", () => {
  it("returns 400 for invalid body", async () => {
    const res = fakeRes();

    await projectController.detectFramework(fakeReq({ body: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns detected framework on success", async () => {
    const result = { framework: "nextjs", presets: [] };
    detection.detectFramework.mockResolvedValue(result as any);
    const res = fakeRes();

    await projectController.detectFramework(
      fakeReq({ body: { repositoryUrl: "https://github.com/user/repo" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: result });
  });

  it("returns error status for ProjectDetectionError", async () => {
    const { ProjectDetectionError } = await import("./project-detection.service.js");
    detection.detectFramework.mockRejectedValue(
      new ProjectDetectionError("Not found", 404),
    );
    const res = fakeRes();

    await projectController.detectFramework(
      fakeReq({ body: { repositoryUrl: "https://github.com/user/repo" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });
});

describe("create", () => {
  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await projectController.create(fakeReq({ auth: null }), res, next);

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 for invalid body", async () => {
    const res = fakeRes();

    await projectController.create(fakeReq({ body: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 409 when project domain exists", async () => {
    service.createProject.mockResolvedValue(null);
    const res = fakeRes();

    await projectController.create(
      fakeReq({
        body: {
          name: "App",
          repositoryUrl: "https://github.com/user/repo",
        },
      }),
      res,
      next,
    );

    expect(res.statusCode).toBe(409);
  });

  it("returns 201 with project on success", async () => {
    const project = { id: "p1", name: "App" };
    service.createProject.mockResolvedValue(project as any);
    const res = fakeRes();

    await projectController.create(
      fakeReq({
        body: {
          name: "App",
          repositoryUrl: "https://github.com/user/repo",
        },
      }),
      res,
      next,
    );

    expect(res.statusCode).toBe(201);
  });
});

describe("getAll", () => {
  it("returns all projects", async () => {
    service.getProjects.mockResolvedValue([{ id: "p1" }] as any);
    const res = fakeRes();

    await projectController.getAll(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
  });
});

describe("getOne", () => {
  it("returns 400 when id is missing", async () => {
    const res = fakeRes();

    await projectController.getOne(fakeReq({ params: {} }), res, next);

    expect(res.statusCode).toBe(400);
  });

  it("returns 404 when not found", async () => {
    service.getProjectById.mockResolvedValue(null);
    const res = fakeRes();

    await projectController.getOne(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns project on success", async () => {
    service.getProjectById.mockResolvedValue({ id: "p1" } as any);
    const res = fakeRes();

    await projectController.getOne(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("update", () => {
  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await projectController.update(
      fakeReq({ params: { id: "p1" }, auth: null }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 for invalid body", async () => {
    const res = fakeRes();

    await projectController.update(
      fakeReq({ params: { id: "p1" }, body: {} }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns 409 when domain exists", async () => {
    service.updateProject.mockResolvedValue({ ok: false, reason: "domain_exists" });
    const res = fakeRes();

    await projectController.update(
      fakeReq({ params: { id: "p1" }, body: { name: "New" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(409);
  });

  it("returns 404 when project not found", async () => {
    service.updateProject.mockResolvedValue({ ok: false, reason: "project_not_found" });
    const res = fakeRes();

    await projectController.update(
      fakeReq({ params: { id: "p1" }, body: { name: "New" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns updated project on success", async () => {
    service.updateProject.mockResolvedValue({
      ok: true,
      project: { id: "p1" },
    } as any);
    const res = fakeRes();

    await projectController.update(
      fakeReq({ params: { id: "p1" }, body: { name: "New" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("deploy", () => {
  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await projectController.deploy(
      fakeReq({ params: { id: "p1" }, auth: null }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
  });

  it("returns 404 when project not found", async () => {
    service.deployProject.mockResolvedValue(null);
    const res = fakeRes();

    await projectController.deploy(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns 201 with deployment on success", async () => {
    service.deployProject.mockResolvedValue({ id: "d1" } as any);
    const res = fakeRes();

    await projectController.deploy(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(201);
  });
});

describe("rollback", () => {
  it("returns 400 when rollback source not running", async () => {
    service.rollbackProject.mockResolvedValue({
      ok: false,
      reason: "source_not_running",
    });
    const res = fakeRes();

    await projectController.rollback(
      fakeReq({ params: { id: "p1" }, body: { deploymentId: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns 201 with deployment on success", async () => {
    service.rollbackProject.mockResolvedValue({
      ok: true,
      deployment: { id: "d2" },
    } as any);
    const res = fakeRes();

    await projectController.rollback(
      fakeReq({ params: { id: "p1" }, body: { deploymentId: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(201);
  });
});

describe("cancelDeployment", () => {
  it("returns 404 when deployment not found", async () => {
    service.cancelDeployment.mockResolvedValue({
      ok: false,
      reason: "deployment_not_found",
    });
    const res = fakeRes();

    await projectController.cancelDeployment(
      fakeReq({ params: { id: "p1", deploymentId: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns 409 when deployment cannot be canceled", async () => {
    service.cancelDeployment.mockResolvedValue({
      ok: false,
      reason: "deployment_not_active",
    });
    const res = fakeRes();

    await projectController.cancelDeployment(
      fakeReq({ params: { id: "p1", deploymentId: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(409);
  });

  it("returns canceled deployment on success", async () => {
    service.cancelDeployment.mockResolvedValue({
      ok: true,
      deployment: { id: "d1", status: "stopped" },
    } as any);
    const res = fakeRes();

    await projectController.cancelDeployment(
      fakeReq({ params: { id: "p1", deploymentId: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("remove", () => {
  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await projectController.remove(
      fakeReq({ params: { id: "p1" }, auth: null }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
  });

  it("returns 404 when not found", async () => {
    service.deleteProject.mockResolvedValue(null);
    const res = fakeRes();

    await projectController.remove(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns deleted project on success", async () => {
    service.deleteProject.mockResolvedValue({ id: "p1" } as any);
    const res = fakeRes();

    await projectController.remove(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("getDeployments", () => {
  it("returns 404 when project not found", async () => {
    service.getDeployments.mockResolvedValue(null);
    const res = fakeRes();

    await projectController.getDeployments(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns deployments on success", async () => {
    service.getDeployments.mockResolvedValue([{ id: "d1" }] as any);
    const res = fakeRes();

    await projectController.getDeployments(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("getDeployment", () => {
  it("returns 404 when deployment not found", async () => {
    service.getDeployment.mockResolvedValue(null);
    const res = fakeRes();

    await projectController.getDeployment(
      fakeReq({ params: { id: "p1", deploymentId: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns deployment on success", async () => {
    service.getDeployment.mockResolvedValue({ id: "d1" } as any);
    const res = fakeRes();

    await projectController.getDeployment(
      fakeReq({ params: { id: "p1", deploymentId: "d1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("getAnalytics", () => {
  it("returns 404 when project not found", async () => {
    analytics.getRequestLogs.mockResolvedValue(null);
    const res = fakeRes();

    await projectController.getAnalytics(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns analytics on success", async () => {
    analytics.getRequestLogs.mockResolvedValue([]);
    const res = fakeRes();

    await projectController.getAnalytics(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("addDomain", () => {
  it("returns 401 when not authenticated", async () => {
    const res = fakeRes();

    await projectController.addDomain(
      fakeReq({ params: { id: "p1" }, auth: null }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
  });

  it("returns 400 for invalid domain", async () => {
    const res = fakeRes();

    await projectController.addDomain(
      fakeReq({ params: { id: "p1" }, body: { domain: "" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns 404 when project not found", async () => {
    service.addDomainToProject.mockResolvedValue({
      ok: false,
      reason: "project_not_found",
    });
    const res = fakeRes();

    await projectController.addDomain(
      fakeReq({
        params: { id: "p1" },
        body: { domain: "custom.example.com" },
      }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns 409 when domain already assigned", async () => {
    service.addDomainToProject.mockResolvedValue({
      ok: false,
      reason: "domain_exists",
    });
    const res = fakeRes();

    await projectController.addDomain(
      fakeReq({
        params: { id: "p1" },
        body: { domain: "custom.example.com" },
      }),
      res,
      next,
    );

    expect(res.statusCode).toBe(409);
  });
});

describe("webhook", () => {
  it("returns 404 when project not found", async () => {
    service.getProjectById.mockResolvedValue(null);
    const res = fakeRes();

    await projectController.webhook(
      fakeReq({ params: { id: "p1" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(404);
  });

  it("returns 401 for invalid signature", async () => {
    service.getProjectById.mockResolvedValue({
      id: "p1",
      webhookSecret: "secret",
      branch: "main",
    } as any);
    const res = fakeRes();

    await projectController.webhook(
      fakeReq({ params: { id: "p1" }, body: {} }),
      res,
      next,
    );

    expect(res.statusCode).toBe(401);
  });
});
