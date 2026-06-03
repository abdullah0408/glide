import { describe, expect, it } from "vitest";
import {
  passwordStrengthError,
  validateChangePassword,
  validateLogin,
  validateSetupRoot,
} from "./auth.validation.js";

// A password that satisfies every rule, reused across tests.
const STRONG_PASSWORD = "Tr0ubadour-River-92";

describe("passwordStrengthError", () => {
  it("returns null for a strong password", () => {
    expect(passwordStrengthError(STRONG_PASSWORD)).toBeNull();
  });

  // `it.each` runs the same test body once per row in the table. This is the
  // clean way to check many similar input -> expected-message cases.
  it.each([
    ["", "password is required"],
    ["short1!", "password must be at least 12 characters"],
    ["a".repeat(129), "password must be 128 characters or fewer"],
    [" leadingspace1234", "password cannot start or end with whitespace"],
    ["password123!", "password is too common"],
  ])("rejects %j with the right message", (input, expectedError) => {
    expect(passwordStrengthError(input)).toBe(expectedError);
  });

  it("rejects passwords that contain the email name", () => {
    expect(
      passwordStrengthError("alibaba-Secret-12", { email: "alibaba@x.com" }),
    ).toBe("password cannot contain the email name");
  });

  it("rejects passwords that contain the account name", () => {
    expect(
      passwordStrengthError("Jonathansmith-12xy", { name: "Jonathan Smith" }),
    ).toBe("password cannot contain the account name");
  });

  it("requires 3 character types when under 20 characters", () => {
    // 12 lowercase letters: only 1 category -> rejected.
    expect(passwordStrengthError("abcdefghijkl")).toBe(
      "password must use at least 3 character types or be 20+ characters",
    );
  });

  it("allows a long passphrase with few character types", () => {
    // 20+ chars are allowed even with only one character type.
    expect(passwordStrengthError("abcdefghijklmnopqrstuvwx")).toBeNull();
  });
});

describe("validateSetupRoot", () => {
  it("accepts a valid payload and normalizes name/email", () => {
    const result = validateSetupRoot({
      name: "  Root Admin  ",
      email: "ADMIN@Example.COM",
      password: STRONG_PASSWORD,
    });

    expect(result).toEqual({
      success: true,
      data: {
        name: "Root Admin",
        email: "admin@example.com",
        password: STRONG_PASSWORD,
      },
    });
  });

  it("rejects a missing name", () => {
    const result = validateSetupRoot({ email: "a@b.com", password: STRONG_PASSWORD });

    expect(result).toEqual({ success: false, error: "name is required" });
  });

  it("rejects an invalid email", () => {
    const result = validateSetupRoot({
      name: "Root",
      email: "not-an-email",
      password: STRONG_PASSWORD,
    });

    expect(result).toEqual({ success: false, error: "email must be valid" });
  });

  it("rejects a non-object body", () => {
    expect(validateSetupRoot(null).success).toBe(false);
    expect(validateSetupRoot("string").success).toBe(false);
  });
});

describe("validateLogin", () => {
  it("accepts a valid payload and normalizes the email", () => {
    const result = validateLogin({ email: " User@Test.COM ", password: "anything" });

    expect(result).toEqual({
      success: true,
      data: { email: "user@test.com", password: "anything" },
    });
  });

  it("does not enforce password strength on login", () => {
    // Login must accept weak/old passwords; strength is only enforced on set.
    const result = validateLogin({ email: "u@t.com", password: "weak" });

    expect(result.success).toBe(true);
  });

  it("rejects an empty password", () => {
    expect(validateLogin({ email: "u@t.com", password: "" })).toEqual({
      success: false,
      error: "password is required",
    });
  });
});

describe("validateChangePassword", () => {
  const context = { email: "user@test.com", name: "Test User" };

  it("accepts a valid change", () => {
    const result = validateChangePassword(
      { currentPassword: "old-password-1", newPassword: STRONG_PASSWORD },
      context,
    );

    expect(result).toEqual({
      success: true,
      data: { currentPassword: "old-password-1", newPassword: STRONG_PASSWORD },
    });
  });

  it("requires the current password", () => {
    expect(
      validateChangePassword({ newPassword: STRONG_PASSWORD }, context),
    ).toEqual({ success: false, error: "current password is required" });
  });

  it("enforces strength on the new password", () => {
    const result = validateChangePassword(
      { currentPassword: "old-password-1", newPassword: "weak" },
      context,
    );

    expect(result.success).toBe(false);
  });

  it("rejects reusing the same password", () => {
    expect(
      validateChangePassword(
        { currentPassword: STRONG_PASSWORD, newPassword: STRONG_PASSWORD },
        context,
      ),
    ).toEqual({ success: false, error: "new password must be different" });
  });
});
