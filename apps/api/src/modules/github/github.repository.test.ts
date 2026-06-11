import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../settings/settings.repository.js", () => ({
  settingsRepository: {
    get: vi.fn(),
    upsert: vi.fn(),
  },
}));

import { settingsRepository } from "../settings/settings.repository.js";
import { githubRepository } from "./github.repository.js";

const mockSettings = vi.mocked(settingsRepository);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("get", () => {
  it("returns default settings when no stored value", async () => {
    mockSettings.get.mockResolvedValue(null);

    const result = await githubRepository.get();

    expect(result.mode).toBe("none");
  });

  it("parses stored settings", async () => {
    mockSettings.get.mockResolvedValue(
      JSON.stringify({
        mode: "manual",
        manualToken: "ghp_abc123",
        updatedAt: "2025-01-01T00:00:00Z",
      }),
    );

    const result = await githubRepository.get();

    expect(result.mode).toBe("manual");
    expect(result.manualToken).toBe("ghp_abc123");
  });

  it("handles invalid JSON gracefully", async () => {
    mockSettings.get.mockResolvedValue("not-json");

    const result = await githubRepository.get();

    expect(result.mode).toBe("none");
  });

  it("normalizes invalid mode to none", async () => {
    mockSettings.get.mockResolvedValue(
      JSON.stringify({ mode: "invalid", updatedAt: "2025-01-01" }),
    );

    const result = await githubRepository.get();

    expect(result.mode).toBe("none");
  });

  it("preserves connector fields", async () => {
    mockSettings.get.mockResolvedValue(
      JSON.stringify({
        mode: "managed",
        connectorUrl: "https://connector.example.com",
        connectorConnectionId: "c1",
        connectorConnectionSecret: "s1",
        githubAccount: "user",
        installationId: "i1",
        updatedAt: "2025-01-01",
      }),
    );

    const result = await githubRepository.get();

    expect(result.connectorUrl).toBe("https://connector.example.com");
    expect(result.connectorConnectionId).toBe("c1");
    expect(result.connectorConnectionSecret).toBe("s1");
    expect(result.githubAccount).toBe("user");
    expect(result.installationId).toBe("i1");
  });

  it("ignores empty string fields", async () => {
    mockSettings.get.mockResolvedValue(
      JSON.stringify({
        mode: "manual",
        manualToken: "",
        connectorUrl: "",
        updatedAt: "2025-01-01",
      }),
    );

    const result = await githubRepository.get();

    expect(result.manualToken).toBeUndefined();
    expect(result.connectorUrl).toBeUndefined();
  });

  it("defaults missing updatedAt", async () => {
    mockSettings.get.mockResolvedValue(JSON.stringify({ mode: "none" }));

    const result = await githubRepository.get();

    expect(result.updatedAt).toBe(new Date(0).toISOString());
  });
});

describe("save", () => {
  it("saves settings with updated timestamp", async () => {
    mockSettings.upsert.mockResolvedValue(undefined as any);

    const result = await githubRepository.save({
      mode: "manual",
      manualToken: "ghp_abc",
      updatedAt: "2025-01-01",
    });

    expect(result.mode).toBe("manual");
    expect(result.manualToken).toBe("ghp_abc");
    expect(result.updatedAt).not.toBe("2025-01-01"); // updated
    expect(mockSettings.upsert).toHaveBeenCalledWith(
      "github_settings",
      expect.any(String),
    );
  });
});
