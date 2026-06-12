import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./settings.service.js", () => ({
  settingsService: {
    getDashboardDomains: vi.fn(),
    updateDashboardDomains: vi.fn(),
    getDeploymentSettings: vi.fn(),
    updateDeploymentSettings: vi.fn(),
  },
}));

import type { Response } from "express";
import { settingsController } from "./settings.controller.js";
import { settingsService } from "./settings.service.js";

const service = vi.mocked(settingsService);

function fakeReq(opts: { body?: unknown } = {}) {
  return { body: opts.body } as any;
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

describe("getDashboardDomains", () => {
  it("returns dashboard domain settings", async () => {
    const settings = { dashboardDomain: "dash.example.com" };
    service.getDashboardDomains.mockResolvedValue(settings as any);
    const res = fakeRes();

    await settingsController.getDashboardDomains(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: settings });
  });

  it("forwards errors to next()", async () => {
    service.getDashboardDomains.mockRejectedValue(new Error("fail"));
    const res = fakeRes();

    await settingsController.getDashboardDomains(fakeReq(), res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe("updateDashboardDomains", () => {
  it("returns 400 for invalid body", async () => {
    const res = fakeRes();

    await settingsController.updateDashboardDomains(
      fakeReq({ body: { dashboardDomain: 123 } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns updated settings on success", async () => {
    const settings = { dashboardDomain: "dash.example.com" };
    service.updateDashboardDomains.mockResolvedValue(settings as any);
    const res = fakeRes();

    await settingsController.updateDashboardDomains(
      fakeReq({ body: { dashboardDomain: "dash.example.com" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });

  it("forwards errors to next()", async () => {
    service.updateDashboardDomains.mockRejectedValue(new Error("fail"));
    const res = fakeRes();

    await settingsController.updateDashboardDomains(
      fakeReq({ body: { dashboardDomain: "dash.example.com" } }),
      res,
      next,
    );

    expect(next).toHaveBeenCalled();
  });
});

describe("getDeploymentSettings", () => {
  it("returns deployment settings", async () => {
    const settings = { registryHost: "registry.example.com" };
    service.getDeploymentSettings.mockResolvedValue(settings as any);
    const res = fakeRes();

    await settingsController.getDeploymentSettings(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
  });
});

describe("updateDeploymentSettings", () => {
  it("returns 400 for invalid body", async () => {
    const res = fakeRes();

    await settingsController.updateDeploymentSettings(
      fakeReq({ body: { defaultBuildServerId: 123 } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
  });

  it("returns updated settings on success", async () => {
    const settings = { registryHost: "reg.example.com" };
    service.updateDeploymentSettings.mockResolvedValue(settings as any);
    const res = fakeRes();

    await settingsController.updateDeploymentSettings(
      fakeReq({ body: { registryHost: "reg.example.com" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
  });
});
