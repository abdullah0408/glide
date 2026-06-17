import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../database/query.js", () => ({
  query: vi.fn(),
}));

import { query } from "../../database/query.js";
import { serverNodeRepository } from "./server-node.repository.js";

const mockQuery = vi.mocked(query);

function makeServerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "server_abc",
    name: "Local",
    workerUrl: "http://localhost:4000",
    routingHost: "127.0.0.1",
    status: "online",
    lastHeartbeatAt: new Date(),
    capabilities: '["build","deploy"]',
    workerSigningSecret: "secret",
    workerApiToken: "token",
    allowInsecureWorkerHttp: true,
    version: "1.0.0",
    createdAt: new Date("2025-01-01"),
    updatedAt: new Date("2025-01-01"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("create", () => {
  it("inserts a server node and returns the record", async () => {
    mockQuery.mockResolvedValueOnce([makeServerRow()]);

    const result = await serverNodeRepository.create({
      name: "Local",
      workerUrl: "http://localhost:4000",
      routingHost: "127.0.0.1",
      capabilities: ["build", "deploy"],
      workerSigningSecret: "secret",
      workerApiToken: "token",
      allowInsecureWorkerHttp: true,
    });

    expect(result.id).toBe("server_abc");
    expect(result.capabilities).toEqual(["build", "deploy"]);
  });
});

describe("findAll", () => {
  it("returns all server nodes", async () => {
    mockQuery.mockResolvedValueOnce([
      makeServerRow(),
      makeServerRow({ id: "s2" }),
    ]);

    const result = await serverNodeRepository.findAll();

    expect(result.length).toBe(2);
  });

  it("parses capabilities from JSON string", async () => {
    mockQuery.mockResolvedValueOnce([
      makeServerRow({ capabilities: '["caddy","registry","backup","swarm"]' }),
    ]);

    const result = await serverNodeRepository.findAll();

    expect(result[0].capabilities).toEqual([
      "caddy",
      "registry",
      "backup",
      "swarm",
    ]);
  });

  it("handles invalid capabilities JSON", async () => {
    mockQuery.mockResolvedValueOnce([
      makeServerRow({ capabilities: "invalid" }),
    ]);

    const result = await serverNodeRepository.findAll();

    expect(result[0].capabilities).toEqual([]);
  });

  it("handles null capabilities", async () => {
    mockQuery.mockResolvedValueOnce([makeServerRow({ capabilities: null })]);

    const result = await serverNodeRepository.findAll();

    expect(result[0].capabilities).toEqual([]);
  });

  it("filters invalid capability values", async () => {
    mockQuery.mockResolvedValueOnce([
      makeServerRow({ capabilities: '["build","invalid","deploy"]' }),
    ]);

    const result = await serverNodeRepository.findAll();

    expect(result[0].capabilities).toEqual(["build", "deploy"]);
  });
});

describe("findById", () => {
  it("returns a server node when found", async () => {
    mockQuery.mockResolvedValueOnce([makeServerRow()]);

    const result = await serverNodeRepository.findById("server_abc");

    expect(result).not.toBeNull();
    expect(result!.id).toBe("server_abc");
  });

  it("returns null when not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await serverNodeRepository.findById("missing");

    expect(result).toBeNull();
  });
});

describe("update", () => {
  it("updates provided fields", async () => {
    mockQuery.mockResolvedValueOnce([makeServerRow({ name: "Updated" })]);

    const result = await serverNodeRepository.update("server_abc", {
      name: "Updated",
    });

    expect(result).not.toBeNull();
    expect(result!.name).toBe("Updated");
  });

  it("returns findById result when no fields to update", async () => {
    mockQuery.mockResolvedValueOnce([makeServerRow()]);

    const result = await serverNodeRepository.update("server_abc", {});

    expect(result).not.toBeNull();
  });

  it("returns null when not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await serverNodeRepository.update("missing", { name: "X" });

    expect(result).toBeNull();
  });
});

describe("markHeartbeat", () => {
  it("updates heartbeat and returns the node", async () => {
    mockQuery.mockResolvedValueOnce([makeServerRow({ status: "online" })]);

    const result = await serverNodeRepository.markHeartbeat({
      id: "server_abc",
      status: "online",
    });

    expect(result).not.toBeNull();
    expect(result!.status).toBe("online");
  });
});

describe("delete", () => {
  it("deletes and returns the node when found", async () => {
    mockQuery.mockResolvedValueOnce([makeServerRow()]);

    const result = await serverNodeRepository.delete("server_abc");

    expect(result).not.toBeNull();
  });

  it("returns null when not found", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await serverNodeRepository.delete("missing");

    expect(result).toBeNull();
  });
});

describe("createRegistrationToken", () => {
  it("creates a registration token", async () => {
    const tokenRow = {
      id: "server_token_abc",
      tokenHash: "hash",
      expiresAt: new Date(),
      usedAt: null,
      createdAt: new Date(),
    };
    mockQuery.mockResolvedValueOnce([tokenRow]);

    const result = await serverNodeRepository.createRegistrationToken({
      tokenHash: "hash",
      expiresAt: new Date(),
    });

    expect(result.id).toBe("server_token_abc");
  });
});

describe("consumeRegistrationToken", () => {
  it("consumes a valid token", async () => {
    const tokenRow = {
      id: "server_token_abc",
      tokenHash: "hash",
      expiresAt: new Date(),
      usedAt: new Date(),
      createdAt: new Date(),
    };
    mockQuery.mockResolvedValueOnce([tokenRow]);

    const result = await serverNodeRepository.consumeRegistrationToken("hash");

    expect(result).not.toBeNull();
  });

  it("returns null for expired or used token", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await serverNodeRepository.consumeRegistrationToken("hash");

    expect(result).toBeNull();
  });
});
