import { beforeEach, describe, expect, it, vi } from "vitest";
import { githubRepository } from "./github.repository.js";
import { githubService } from "./github.service.js";
import type { GithubSettingsRecord } from "./github.types.js";

vi.mock("./github.repository.js");
vi.mock("../../config/logger.js", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));
vi.mock("../../config/env.js", () => ({
  env: {
    githubConnectorStateSecret: "test-secret-12345678901234567890",
    githubConnectorUrl: "https://connector.example.com",
    githubApiTimeoutMs: 5000,
  }
}));

const mockSettings: GithubSettingsRecord = {
  mode: "none",
  updatedAt: new Date(),
};

const mockFetch = vi.fn();
global.fetch = mockFetch;

describe("Github Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  describe("getSettings", () => {
    it("should return settings with masked sensitive fields", async () => {
      vi.mocked(githubRepository.get).mockResolvedValue({
        ...mockSettings,
        mode: "manual",
        manualToken: "secret-token",
        connectorConnectionSecret: "secret-conn",
      });

      const result = await githubService.getSettings();
      expect(result.manualTokenSet).toBe(true);
      expect((result as any).manualToken).toBeUndefined();
      expect(result.connectorConnectionSecretSet).toBe(true);
    });
  });

  describe("updateSettings", () => {
    it("should clear sensitive fields when mode is none", async () => {
      vi.mocked(githubRepository.get).mockResolvedValue({
        ...mockSettings,
        mode: "managed",
        manualToken: "secret",
        connectorConnectionId: "id",
        connectorConnectionSecret: "sec",
        githubAccount: "acc",
        installationId: "inst",
      });
      vi.mocked(githubRepository.save).mockResolvedValue({ ...mockSettings, mode: "none" });

      const result = await githubService.updateSettings({ mode: "none" });

      expect(githubRepository.save).toHaveBeenCalledWith(
        expect.not.objectContaining({
          manualToken: expect.anything(),
          connectorConnectionId: expect.anything(),
        })
      );
      expect(result.mode).toBe("none");
    });
  });

  describe("buildConnectUrl", () => {
    it("should build connect url with state", async () => {
      vi.mocked(githubRepository.get).mockResolvedValue(mockSettings);

      const result = await githubService.buildConnectUrl({ host: "test.localhost" });
      expect(result.url).toContain("test.localhost");
      expect(result.state).toContain(".");
    });
  });

  describe("test", () => {
    it("should throw if none mode", async () => {
      vi.mocked(githubRepository.get).mockResolvedValue(mockSettings);
      await expect(githubService.test()).rejects.toThrow("GitHub connection is not configured");
    });

    it("should fetch manual token repos", async () => {
      vi.mocked(githubRepository.get).mockResolvedValue({
        ...mockSettings,
        mode: "manual",
        manualToken: "test-token",
      });

      mockFetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => [{ id: 1, name: "repo1", owner: { login: "test" } }],
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ login: "test-user" }),
        });

      const result = await githubService.test();
      expect(result.ok).toBe(true);
      expect(result.repoCount).toBe(1);
      expect(result.account).toBe("test-user");
    });
  });
});
