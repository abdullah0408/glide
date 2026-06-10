import type { MarketplaceTemplate } from "@glide/shared";
import { describe, expect, it } from "vitest";
import {
  validateInstallRequest,
  validateComposeAgainstTemplate,
  validateEnvAgainstTemplate,
} from "./marketplace.validation.js";

const mockTemplate: MarketplaceTemplate = {
  slug: "test-app",
  name: "Test App",
  description: "",
  composeFile: "",
  ports: [{ name: "GLIDE_PORT", container: 3000, description: "" }],
  env: [
    { key: "REQUIRED_VAR", required: true, description: "" },
    { key: "OPTIONAL_VAR", required: false, default: "default-val", description: "" },
  ],
  category: "app"
};

describe("Marketplace Validation", () => {
  describe("validateInstallRequest", () => {
    it("should validate a correct install request", () => {
      const result = validateInstallRequest({
        templateSlug: "test-app",
        name: "My App",
      });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.name).toBe("My App");
    });

    it("should map empty strings to undefined for optional fields", () => {
      const result = validateInstallRequest({
        templateSlug: "test-app",
        name: "My App",
        domain: "   ",
      });
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.domain).toBeUndefined();
    });
    
    it("should fail if required fields missing", () => {
      const result = validateInstallRequest({
        name: "My App",
      });
      expect(result.success).toBe(false);
    });
  });

  describe("validateComposeAgainstTemplate", () => {
    it("should validate when compose matches placeholders", () => {
      const compose = "ports: ['${GLIDE_PORT}:3000']";
      const result = validateComposeAgainstTemplate(compose, mockTemplate);
      expect(result.ok).toBe(true);
    });

    it("should fail when compose references undeclared placeholder", () => {
      const compose = "ports: ['${GLIDE_PORT_999}:3000']\nports: ['${GLIDE_PORT}:3000']";
      const result = validateComposeAgainstTemplate(compose, mockTemplate);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("GLIDE_PORT_999");
    });

    it("should fail when compose is missing required placeholder", () => {
      const compose = "ports: ['8080:3000']";
      const result = validateComposeAgainstTemplate(compose, mockTemplate);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("GLIDE_PORT");
    });
  });

  describe("validateEnvAgainstTemplate", () => {
    it("should validate and merge defaults", () => {
      const env = "REQUIRED_VAR=123";
      const result = validateEnvAgainstTemplate(env, mockTemplate);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.merged).toContain("REQUIRED_VAR=123");
        expect(result.merged).toContain("OPTIONAL_VAR=default-val");
      }
    });

    it("should fail if missing required variable", () => {
      const env = "OTHER=123";
      const result = validateEnvAgainstTemplate(env, mockTemplate);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("REQUIRED_VAR");
    });

    it("should fail on invalid env lines", () => {
      const env = "INVALID_LINE";
      const result = validateEnvAgainstTemplate(env, mockTemplate);
      expect(result.ok).toBe(false);
    });
    
    it("should skip empty lines and comments", () => {
      const env = "\n#comment\nREQUIRED_VAR=123";
      const result = validateEnvAgainstTemplate(env, mockTemplate);
      expect(result.ok).toBe(true);
    });
  });
});
