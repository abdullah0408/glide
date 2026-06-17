import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  listRecords: vi.fn(),
  sendPruneImagesRequest: vi.fn(),
  logger: {
    error: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
  },
}));

vi.mock("../../database/query.js", () => ({
  query: mocks.query,
}));

vi.mock("../../config/logger.js", () => ({
  logger: mocks.logger,
}));

vi.mock("../server-node/server-node.service.js", () => ({
  serverNodeService: {
    listRecords: mocks.listRecords,
  },
}));

vi.mock("../worker/worker-client.js", () => ({
  workerClient: {
    sendPruneImagesRequest: mocks.sendPruneImagesRequest,
  },
}));

import { logRetentionService } from "./log-retention.service.js";

function serverNode(overrides: Record<string, unknown> = {}) {
  return {
    id: "server_1",
    name: "Builder",
    workerUrl: "http://localhost:4000",
    routingHost: "127.0.0.1",
    status: "online",
    lastHeartbeatAt: new Date(),
    capabilities: ["build"],
    workerSigningSecret: "secret",
    workerApiToken: "token",
    allowInsecureWorkerHttp: true,
    version: "1.0.0",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("logRetentionService.runOnce", () => {
  it("prunes logs and release groups, then fans stale image tags out to workers", async () => {
    mocks.query
      .mockResolvedValueOnce([{ count: 2 }])
      .mockResolvedValueOnce([{ count: 1 }])
      .mockResolvedValueOnce([
        { count: 3, imageTags: ["registry/app:a", "registry/app:b"] },
      ])
      .mockResolvedValueOnce([
        { imageTag: "registry/app:b" },
        { imageTag: "registry/app:c" },
      ]);
    mocks.listRecords.mockResolvedValueOnce([
      serverNode({ id: "server_build", capabilities: ["build"] }),
      serverNode({ id: "server_caddy", capabilities: ["caddy"] }),
    ]);
    mocks.sendPruneImagesRequest.mockResolvedValue(undefined);

    const result = await logRetentionService.runOnce();

    expect(result).toEqual({
      serviceReleaseLogsPruned: 2,
      deploymentLogsPruned: 1,
      releaseGroupsPruned: 3,
      imageTagsPruneRequested: 3,
      workerImagePruneRequestsSent: 1,
      workerImagePruneRequestsFailed: 0,
    });
    expect(mocks.sendPruneImagesRequest).toHaveBeenCalledOnce();
    expect(mocks.sendPruneImagesRequest).toHaveBeenCalledWith(
      ["registry/app:a", "registry/app:b", "registry/app:c"],
      expect.objectContaining({ id: "server_build" }),
    );
  });

  it("does not contact workers when there are no stale image tags", async () => {
    mocks.query
      .mockResolvedValueOnce([{ count: 0 }])
      .mockResolvedValueOnce([{ count: 0 }])
      .mockResolvedValueOnce([{ count: 0, imageTags: [] }])
      .mockResolvedValueOnce([]);

    const result = await logRetentionService.runOnce();

    expect(result.imageTagsPruneRequested).toBe(0);
    expect(result.workerImagePruneRequestsSent).toBe(0);
    expect(mocks.listRecords).not.toHaveBeenCalled();
    expect(mocks.sendPruneImagesRequest).not.toHaveBeenCalled();
  });
});
