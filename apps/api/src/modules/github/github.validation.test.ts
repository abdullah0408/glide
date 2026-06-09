import { describe, expect, it } from "vitest";
import { validateUpdateGithubSettings, validateConnectorConnection } from "./github.validation.js";

describe("Github Validation", () => {
  describe("validateUpdateGithubSettings", () => {
    it("should validate mode 'none'", () => {
      const result = validateUpdateGithubSettings({ mode: "none" });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.mode).toBe("none");
    });

    it("should validate mode 'manual' with token", () => {
      const result = validateUpdateGithubSettings({ mode: "manual", manualToken: "token" });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.manualToken).toBe("token");
    });

    it("should fail on invalid mode", () => {
      const result = validateUpdateGithubSettings({ mode: "invalid" });
      expect(result.success).toBe(false);
    });
  });

  describe("validateConnectorConnection", () => {
    it("should validate a correct connector connection", () => {
      const result = validateConnectorConnection({
        state: "state-token",
        connectionId: "conn-123",
        connectionSecret: "secret-abc",
        installationId: "inst-456",
        githubAccount: "octocat",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.githubAccount).toBe("octocat");
        expect(result.data.connectionId).toBe("conn-123");
      }
    });

    it("should fail if required fields are missing", () => {
      const result = validateConnectorConnection({
        connectionId: "conn-123",
      });
      expect(result.success).toBe(false);
    });

    it("should fail if fields are empty strings", () => {
      const result = validateConnectorConnection({
        state: "",
        connectionId: "conn",
        connectionSecret: "secret",
        installationId: "inst",
      });
      expect(result.success).toBe(false);
    });

    it("should trim and map empty githubAccount to null", () => {
      const result = validateConnectorConnection({
        state: "state-token",
        connectionId: "conn",
        connectionSecret: "secret",
        installationId: "inst",
        githubAccount: "   ",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.githubAccount).toBeNull();
      }
    });
  });
});
