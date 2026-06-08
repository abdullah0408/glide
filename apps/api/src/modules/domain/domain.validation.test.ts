import { describe, expect, it } from "vitest";
import { validateCreateDomain, validateUpdateDomain, normalizeDomain } from "./domain.validation.js";

describe("Domain Validation", () => {
  describe("validateCreateDomain", () => {
    it("should validate a correct domain", () => {
      const result = validateCreateDomain({ domain: "example.com" });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.domain).toBe("example.com");
    });

    it("should normalize domain (lowercase, remove trailing dot)", () => {
      const result = validateCreateDomain({ domain: "ExAmple.COM." });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.domain).toBe("example.com");
    });

    it("should fail if domain contains protocol", () => {
      const result = validateCreateDomain({ domain: "https://example.com" });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("protocol");
    });

    it("should fail if domain contains path", () => {
      const result = validateCreateDomain({ domain: "example.com/path" });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("path or query string");
    });

    it("should fail on invalid hostname", () => {
      const result = validateCreateDomain({ domain: "-invalid-.com" });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error).toContain("valid hostname");
    });

    it("should fail if domain is missing", () => {
      const result = validateCreateDomain({});
      expect(result.success).toBe(false);
    });
  });

  describe("validateUpdateDomain", () => {
    it("should validate updating projectId", () => {
      const result = validateUpdateDomain({ projectId: "proj-123" });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.projectId).toBe("proj-123");
    });

    it("should normalize empty projectId to null", () => {
      const result = validateUpdateDomain({ projectId: "" });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.projectId).toBeNull();
    });

    it("should accept null projectId", () => {
      const result = validateUpdateDomain({ projectId: null });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.projectId).toBeNull();
    });
  });

  describe("normalizeDomain", () => {
    it("should return normalized domain", () => {
      expect(normalizeDomain("TEST.COM.")).toBe("test.com");
    });

    it("should throw on invalid domain", () => {
      expect(() => normalizeDomain("https://test.com")).toThrow();
    });
  });
});
