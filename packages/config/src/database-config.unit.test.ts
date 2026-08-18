import { describe, expect, it } from "vitest";
import { parseDatabaseConfig } from "./database-config.js";

describe("parseDatabaseConfig", () => {
	it("accepts PostgreSQL connection URLs", () => {
		expect(
			parseDatabaseConfig({
				DATABASE_URL: "postgresql://glide:glide@localhost:5432/glide",
			}),
		).toEqual({
			DATABASE_URL: "postgresql://glide:glide@localhost:5432/glide",
		});
	});

	it.each([undefined, "", "not-a-url", "mysql://localhost/glide"])(
		"rejects an invalid database URL without exposing it",
		(DATABASE_URL) => {
			expect(() => parseDatabaseConfig({ DATABASE_URL })).toThrowError(
				"Invalid database environment configuration: DATABASE_URL",
			);
		},
	);
});
