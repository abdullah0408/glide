import { describe, expect, it } from "vitest";
import { validateUpdateEmailSettings, validateTestEmailTarget } from "./email.validation.js";

describe("Email Validation", () => {
  describe("validateUpdateEmailSettings", () => {
    it("should allow disabling email without provider or fromAddress", () => {
      const result = validateUpdateEmailSettings({ enabled: false, fromAddress: null, fromName: null });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.enabled).toBe(false);
      }
    });

    it("should require provider if enabled", () => {
      const result = validateUpdateEmailSettings({
        enabled: true,
        fromAddress: "test@example.com",
        fromName: "Test",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toContain("provider is required");
      }
    });

    it("should require fromAddress if enabled", () => {
      const result = validateUpdateEmailSettings({
        enabled: true,
        provider: "smtp",
        fromName: "Test",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toContain("fromAddress is required");
      }
    });

    it("should validate a correct payload when enabled", () => {
      const result = validateUpdateEmailSettings({
        enabled: true,
        provider: "smtp",
        fromAddress: "test@example.com",
        fromName: "Test",
        smtp: {
          host: "smtp.example.com",
          port: "465", // string should be converted to number
          secure: true,
          username: "user",
          password: "pw"
        }
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.smtp?.port).toBe(465);
      }
    });

    it("should fail on invalid email address", () => {
      const result = validateUpdateEmailSettings({
        enabled: false,
        fromAddress: "invalid",
        fromName: null
      });
      expect(result.success).toBe(false);
    });

    it("should transform empty provider to null", () => {
      const result = validateUpdateEmailSettings({
        enabled: false,
        provider: "",
        fromAddress: null,
        fromName: null
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.provider).toBeNull();
      }
    });
  });

  describe("validateTestEmailTarget", () => {
    it("should validate a correct email target", () => {
      const result = validateTestEmailTarget({ to: "test@example.com" });
      expect(result.success).toBe(true);
      if (result.success) expect(result.to).toBe("test@example.com");
    });

    it("should fail on invalid email", () => {
      const result = validateTestEmailTarget({ to: "not-an-email" });
      expect(result.success).toBe(false);
    });

    it("should fail if 'to' is missing", () => {
      const result = validateTestEmailTarget({});
      expect(result.success).toBe(false);
    });
  });
});
