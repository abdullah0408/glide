import {
	healthResponseJsonSchema,
	healthResponseSchema,
	notReadyResponseJsonSchema,
	notReadyResponseSchema,
	readyResponseJsonSchema,
	readyResponseSchema,
} from "@glide/contracts";
import type { FastifyPluginAsync } from "fastify";

export type ReadinessCheck = () => Promise<void>;

interface SystemRoutesOptions {
	readinessCheck?: ReadinessCheck;
}

const defaultReadinessCheck: ReadinessCheck = async () => {};

function checkedAt(): string {
	return new Date().toISOString();
}

export const systemRoutes: FastifyPluginAsync<SystemRoutesOptions> = async (
	server,
	options,
) => {
	const readinessCheck = options.readinessCheck ?? defaultReadinessCheck;

	server.get(
		"/health",
		{
			schema: {
				response: {
					200: healthResponseJsonSchema,
				},
			},
		},
		async () =>
			healthResponseSchema.parse({
				service: "control-plane",
				status: "ok",
				checkedAt: checkedAt(),
			}),
	);

	server.get(
		"/ready",
		{
			schema: {
				response: {
					200: readyResponseJsonSchema,
					503: notReadyResponseJsonSchema,
				},
			},
		},
		async (request, reply) => {
			try {
				await readinessCheck();

				return readyResponseSchema.parse({
					service: "control-plane",
					status: "ready",
					checkedAt: checkedAt(),
				});
			} catch (err: unknown) {
				request.log.error({ err }, "Readiness check failed");

				return reply.code(503).send(
					notReadyResponseSchema.parse({
						service: "control-plane",
						status: "not_ready",
						checkedAt: checkedAt(),
					}),
				);
			}
		},
	);
};
