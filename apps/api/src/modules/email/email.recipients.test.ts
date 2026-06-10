import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../database/query.js", () => ({
  query: vi.fn(),
}));

import { query } from "../../database/query.js";
import { emailRecipients, dedupeEmails } from "./email.recipients.js";

const mockQuery = vi.mocked(query);

beforeEach(() => {
  vi.resetAllMocks();
  emailRecipients.invalidate();
});

describe("getAdmins", () => {
  it("returns admin emails from the database", async () => {
    mockQuery.mockResolvedValueOnce([
      { email: "admin@test.com", name: "Admin" },
    ]);

    const result = await emailRecipients.getAdmins();

    expect(result).toEqual([{ email: "admin@test.com", name: "Admin" }]);
  });

  it("returns cached results within TTL", async () => {
    mockQuery.mockResolvedValueOnce([
      { email: "admin@test.com", name: "Admin" },
    ]);

    await emailRecipients.getAdmins();
    const result = await emailRecipients.getAdmins();

    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(result).toEqual([{ email: "admin@test.com", name: "Admin" }]);
  });

  it("refreshes cache after invalidation", async () => {
    mockQuery.mockResolvedValueOnce([
      { email: "admin@test.com", name: "Admin" },
    ]);
    await emailRecipients.getAdmins();

    emailRecipients.invalidate();

    mockQuery.mockResolvedValueOnce([
      { email: "new@test.com", name: "New" },
    ]);
    const result = await emailRecipients.getAdmins();

    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(result).toEqual([{ email: "new@test.com", name: "New" }]);
  });
});

describe("dedupeEmails", () => {
  it("deduplicates and normalizes emails", () => {
    const result = dedupeEmails([
      "Test@Example.com",
      "test@example.com",
      "other@test.com",
    ]);

    expect(result).toEqual(["Test@Example.com", "other@test.com"]);
  });

  it("filters out null and undefined", () => {
    const result = dedupeEmails([null, undefined, "test@test.com"]);

    expect(result).toEqual(["test@test.com"]);
  });

  it("filters out empty strings", () => {
    const result = dedupeEmails(["", "  ", "test@test.com"]);

    expect(result).toEqual(["test@test.com"]);
  });

  it("returns empty array for empty input", () => {
    const result = dedupeEmails([]);

    expect(result).toEqual([]);
  });
});
