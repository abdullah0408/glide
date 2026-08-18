import {
	apiErrorResponseSchema,
	healthResponseSchema,
	notReadyResponseSchema,
	readyResponseSchema,
} from "@glide/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { buildControlPlaneServer } from "./app.js";

const servers: ReturnType<typeof buildControlPlaneServer>[] = [];

afterEach(async () => {
	await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe("control-plane system routes", () => {
	it("reports liveness independently of dependency readiness", async () => {
		const server = buildControlPlaneServer({
			logger: false,
			readinessCheck: async () => {
				throw new Error("database unavailable");
			},
		});
		servers.push(server);

		const response = await server.inject({ method: "GET", url: "/health" });

		expect(response.statusCode).toBe(200);
		expect(healthResponseSchema.parse(response.json())).toMatchObject({
			service: "control-plane",
			status: "ok",
		});
	});

	it("reports readiness when dependencies are available", async () => {
		const server = buildControlPlaneServer({ logger: false });
		servers.push(server);

		const response = await server.inject({ method: "GET", url: "/ready" });

		expect(response.statusCode).toBe(200);
		expect(readyResponseSchema.parse(response.json())).toMatchObject({
			service: "control-plane",
			status: "ready",
		});
	});

	it("returns a safe response when a readiness dependency fails", async () => {
		const server = buildControlPlaneServer({
			logger: false,
			readinessCheck: async () => {
				throw new Error("sensitive dependency failure");
			},
		});
		servers.push(server);

		const response = await server.inject({ method: "GET", url: "/ready" });
		const body = notReadyResponseSchema.parse(response.json());

		expect(response.statusCode).toBe(503);
		expect(body.status).toBe("not_ready");
		expect(response.body).not.toContain("sensitive dependency failure");
	});

	it("returns a correlated response for unknown routes", async () => {
		const server = buildControlPlaneServer({ logger: false });
		servers.push(server);

		const response = await server.inject({ method: "GET", url: "/missing" });
		const body = apiErrorResponseSchema.parse(response.json());

		expect(response.statusCode).toBe(404);
		expect(body).toMatchObject({
			code: "ROUTE_NOT_FOUND",
			message: "Route not found",
		});
	});

	it("does not expose unexpected errors to clients", async () => {
		const server = buildControlPlaneServer({ logger: false });
		server.get("/failure", async () => {
			throw new Error("sensitive internal failure");
		});
		servers.push(server);

		const response = await server.inject({ method: "GET", url: "/failure" });
		const body = apiErrorResponseSchema.parse(response.json());

		expect(response.statusCode).toBe(500);
		expect(body).toMatchObject({
			code: "INTERNAL_SERVER_ERROR",
			message: "An unexpected error occurred",
		});
		expect(response.body).not.toContain("sensitive internal failure");
	});
});
