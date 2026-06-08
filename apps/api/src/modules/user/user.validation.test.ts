import { describe, expect, it } from "vitest";
import { validateCreateUser, validateUpdateUser } from "./user.validation.js";

describe("User Validation", () => {
  describe("validateCreateUser", () => {
    it("should validate a correct create user input", () => {
      const input = {
        name: "Test User",
        email: "test@example.com",
        password: "StrongPassword123!@",
        permissions: ["users:view"],
      };

      const result = validateCreateUser(input);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe(input.name);
        expect(result.data.email).toBe(input.email);
        expect(result.data.permissions).toEqual(["users:view"]);
        expect(result.data.password).toBe("StrongPassword123!@");
      }
    });

    it("should fail when name is missing", () => {
      const result = validateCreateUser({
        email: "test@example.com",
        password: "StrongPassword123!@",
      });
      expect(result.success).toBe(false);
    });

    it("should fail on invalid email", () => {
      const result = validateCreateUser({
        name: "Test User",
        email: "invalid-email",
        password: "StrongPassword123!@",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toContain("valid");
      }
    });

    it("should fail on weak password", () => {
      const result = validateCreateUser({
        name: "Test User",
        email: "test@example.com",
        password: "weak",
      });
      expect(result.success).toBe(false);
    });

    it("should fail when password contains name", () => {
      const result = validateCreateUser({
        name: "TestUser",
        email: "test@example.com",
        password: "TestUser123!@",
      });
      expect(result.success).toBe(false);
    });

    it("should default permissions to empty array if omitted", () => {
      const input = {
        name: "Test User",
        email: "test@example.com",
        password: "StrongPassword123!@",
      };
      const result = validateCreateUser(input);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.permissions).toEqual([]);
      }
    });

    it("should fail on invalid permission", () => {
      const result = validateCreateUser({
        name: "Test User",
        email: "test@example.com",
        password: "StrongPassword123!@",
        permissions: ["invalid:permission"],
      });
      expect(result.success).toBe(false);
    });
  });

  describe("validateUpdateUser", () => {
    it("should validate a correct update user input", () => {
      const input = {
        name: "Updated Name",
      };
      const result = validateUpdateUser(input);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe("Updated Name");
      }
    });

    it("should fail if no fields are provided", () => {
      const result = validateUpdateUser({});
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error).toBe("At least one field is required");
      }
    });

    it("should validate updating multiple fields", () => {
      const result = validateUpdateUser({
        name: "New Name",
        email: "new@example.com",
        permissions: ["users:create"],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe("New Name");
        expect(result.data.email).toBe("new@example.com");
        expect(result.data.permissions).toEqual(["users:create"]);
      }
    });

    it("should fail on invalid email during update", () => {
      const result = validateUpdateUser({
        email: "invalid",
      });
      expect(result.success).toBe(false);
    });
  });
});
