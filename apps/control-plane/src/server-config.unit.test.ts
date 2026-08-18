import { describe, expect, it } from "vitest";
import { parseServerConfig } from "./server-config.js";

describe("parseServerConfig", () => {
	it("uses safe local defaults", () => {
		expect(parseServerConfig({})).toEqual({
			CONTROL_PLANE_BODY_LIMIT: 1_048_576,
			CONTROL_PLANE_HOST: "0.0.0.0",
			CONTROL_PLANE_PORT: 3000,
			CONTROL_PLANE_TRUST_PROXY: false,
			LOG_LEVEL: "info",
		});
	});

	it("parses explicit environment values", () => {
		expect(
			parseServerConfig({
				CONTROL_PLANE_BODY_LIMIT: "2048",
				CONTROL_PLANE_HOST: "127.0.0.1",
				CONTROL_PLANE_PORT: "4000",
				CONTROL_PLANE_TRUST_PROXY: "true",
				LOG_LEVEL: "debug",
			}),
		).toEqual({
			CONTROL_PLANE_BODY_LIMIT: 2048,
			CONTROL_PLANE_HOST: "127.0.0.1",
			CONTROL_PLANE_PORT: 4000,
			CONTROL_PLANE_TRUST_PROXY: true,
			LOG_LEVEL: "debug",
		});
	});

	it("reports invalid fields without exposing their values", () => {
		expect(() =>
			parseServerConfig({
				CONTROL_PLANE_PORT: "secret-invalid-port",
			}),
		).toThrowError(
			"Invalid control-plane environment configuration: CONTROL_PLANE_PORT",
		);
	});
});
