import type { Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./github.service.js", () => ({
  githubService: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    test: vi.fn(),
    listRepositories: vi.fn(),
    buildConnectUrl: vi.fn(),
    saveConnectorConnection: vi.fn(),
    disconnectConnector: vi.fn(),
  },
}));

import { githubController } from "./github.controller.js";
import { githubService } from "./github.service.js";

const service = vi.mocked(githubService);

function fakeReq(opts: { body?: unknown; headers?: Record<string, string> } = {}) {
  const headers = opts.headers ?? {};
  return {
    body: opts.body,
    protocol: "https",
    get: (name: string) => headers[name.toLowerCase()],
  } as any;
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

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getSettings", () => {
  it("returns github settings", async () => {
    const settings = { mode: "none", manualTokenSet: false };
    service.getSettings.mockResolvedValue(settings as any);
    const res = fakeRes();

    await githubController.getSettings(fakeReq(), res, vi.fn());

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: settings });
  });
});

describe("updateSettings", () => {
  it("returns 400 for invalid body", async () => {
    const res = fakeRes();

    await githubController.updateSettings(fakeReq({ body: {} }), res, vi.fn());

    expect(res.statusCode).toBe(400);
  });

  it("returns updated settings on success", async () => {
    const settings = { mode: "manual", manualTokenSet: true };
    service.updateSettings.mockResolvedValue(settings as any);
    const res = fakeRes();

    await githubController.updateSettings(
      fakeReq({ body: { mode: "manual" } }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(200);
  });

  it("returns 400 for configuration errors", async () => {
    service.updateSettings.mockRejectedValue(new Error("not configured"));
    const res = fakeRes();

    await githubController.updateSettings(
      fakeReq({ body: { mode: "manual" } }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(400);
  });
});

describe("test", () => {
  it("returns test result", async () => {
    service.test.mockResolvedValue({ ok: true, account: "user", repoCount: 5 });
    const res = fakeRes();

    await githubController.test(fakeReq(), res, vi.fn());

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { ok: true, account: "user", repoCount: 5 },
    });
  });

  it("returns error status on failure", async () => {
    service.test.mockRejectedValue(new Error("not configured"));
    const res = fakeRes();

    await githubController.test(fakeReq(), res, vi.fn());

    expect(res.statusCode).toBe(400);
  });
});

describe("getRepos", () => {
  it("returns repositories", async () => {
    service.listRepositories.mockResolvedValue([{ id: 1 }] as any);
    const res = fakeRes();

    await githubController.getRepos(fakeReq(), res, vi.fn());

    expect(res.statusCode).toBe(200);
  });

  it("returns 400 when not configured", async () => {
    service.listRepositories.mockRejectedValue(
      new Error("GitHub connection is not configured"),
    );
    const res = fakeRes();

    await githubController.getRepos(fakeReq(), res, vi.fn());

    expect(res.statusCode).toBe(400);
  });
});

describe("getConnectUrl", () => {
  it("returns connect url", async () => {
    service.buildConnectUrl.mockResolvedValue({
      url: "https://connector.example.com/connect",
      state: "abc",
    });
    const res = fakeRes();

    await githubController.getConnectUrl(
      fakeReq({ headers: { origin: "https://app.example.com" } }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(200);
    expect(service.buildConnectUrl).toHaveBeenCalledWith(
      expect.objectContaining({ origin: "https://app.example.com" }),
    );
  });
});

describe("saveConnection", () => {
  it("returns 400 for invalid body", async () => {
    const res = fakeRes();

    await githubController.saveConnection(fakeReq({ body: {} }), res, vi.fn());

    expect(res.statusCode).toBe(400);
  });

  it("returns saved connection on success", async () => {
    const settings = { mode: "managed", connectorConnected: true };
    service.saveConnectorConnection.mockResolvedValue(settings as any);
    const res = fakeRes();

    await githubController.saveConnection(
      fakeReq({
        body: {
          state: "abc",
          connectionId: "c1",
          connectionSecret: "s1",
          installationId: "i1",
        },
      }),
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(200);
  });
});

describe("deleteConnection", () => {
  it("returns disconnected settings", async () => {
    const settings = { mode: "none", connectorConnected: false };
    service.disconnectConnector.mockResolvedValue(settings as any);
    const res = fakeRes();

    await githubController.deleteConnection(fakeReq(), res, vi.fn());

    expect(res.statusCode).toBe(200);
  });

  it("returns 502 on failure", async () => {
    service.disconnectConnector.mockRejectedValue(new Error("connector down"));
    const res = fakeRes();

    await githubController.deleteConnection(fakeReq(), res, vi.fn());

    expect(res.statusCode).toBe(502);
  });
});
