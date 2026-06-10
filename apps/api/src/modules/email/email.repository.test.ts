import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../database/query.js", () => ({
  query: vi.fn(),
}));

import { query } from "../../database/query.js";
import { emailRepository } from "./email.repository.js";

const mockQuery = vi.mocked(query);

function makeSettingsRow(overrides: Record<string, unknown> = {}) {
  return {
    provider: "smtp",
    fromAddress: "test@example.com",
    fromName: "Glide",
    enabled: true,
    config: JSON.stringify({
      smtp: { host: "smtp.example.com", port: 587, secure: false, username: "user", password: "pass" },
    }),
    updatedAt: new Date("2025-01-01"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("get", () => {
  it("returns settings when row exists", async () => {
    mockQuery.mockResolvedValueOnce([makeSettingsRow()]);

    const result = await emailRepository.get();

    expect(result.enabled).toBe(true);
    expect(result.provider).toBe("smtp");
    expect(result.fromAddress).toBe("test@example.com");
    expect(result.config.smtp?.host).toBe("smtp.example.com");
  });

  it("returns defaults when no row exists", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await emailRepository.get();

    expect(result.enabled).toBe(false);
    expect(result.provider).toBeNull();
    expect(result.fromAddress).toBeNull();
    expect(result.config).toEqual({});
  });

  it("handles invalid provider value", async () => {
    mockQuery.mockResolvedValueOnce([makeSettingsRow({ provider: "invalid" })]);

    const result = await emailRepository.get();

    expect(result.provider).toBeNull();
  });

  it("handles invalid JSON config", async () => {
    mockQuery.mockResolvedValueOnce([makeSettingsRow({ config: "not-json" })]);

    const result = await emailRepository.get();

    expect(result.config).toEqual({});
  });

  it("handles non-object JSON config", async () => {
    mockQuery.mockResolvedValueOnce([makeSettingsRow({ config: '"string"' })]);

    const result = await emailRepository.get();

    expect(result.config).toEqual({});
  });
});

describe("upsert", () => {
  it("inserts or updates settings and returns the record", async () => {
    const row = makeSettingsRow({ provider: "resend", config: JSON.stringify({ resend: { apiKey: "key" } }) });
    mockQuery.mockResolvedValueOnce([row]);

    const result = await emailRepository.upsert({
      enabled: true,
      provider: "resend",
      fromAddress: "test@example.com",
      fromName: "Glide",
      config: { resend: { apiKey: "key" } },
    });

    expect(result.provider).toBe("resend");
    expect(result.config.resend?.apiKey).toBe("key");
  });
});
