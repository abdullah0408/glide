import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../database/query.js", () => ({
  query: vi.fn(),
}));

import { query } from "../../database/query.js";
import { settingsRepository } from "./settings.repository.js";

const mockQuery = vi.mocked(query);

beforeEach(() => {
  vi.resetAllMocks();
});

describe("get", () => {
  it("returns the value when key exists", async () => {
    mockQuery.mockResolvedValueOnce([{ value: '{"key":"value"}' }]);

    const result = await settingsRepository.get("test_key");

    expect(result).toBe('{"key":"value"}');
  });

  it("returns null when key does not exist", async () => {
    mockQuery.mockResolvedValueOnce([]);

    const result = await settingsRepository.get("missing_key");

    expect(result).toBeNull();
  });
});

describe("upsert", () => {
  it("inserts or updates a setting", async () => {
    mockQuery.mockResolvedValueOnce([]);

    await settingsRepository.upsert("test_key", '{"key":"value"}');

    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO"),
      expect.arrayContaining(["test_key", '{"key":"value"}']),
    );
  });
});
