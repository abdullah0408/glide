import { apiErrorResponseSchema } from "@glide/contracts";
import Fastify, { type FastifyInstance } from "fastify";
import {
	type ReadinessCheck,
	systemRoutes,
} from "./modules/system/system.routes.js";

export interface BuildControlPlaneServerOptions {
	bodyLimit?: number;
	logLevel?: string;
	logger?: boolean;
	readinessCheck?: ReadinessCheck;
	trustProxy?: boolean;
}

const REDACTED_LOG_PATHS = [
	"req.headers.authorization",
	"req.headers.cookie",
	"res.headers['set-cookie']",
];

function statusCodeFromError(error: unknown): number {
	if (
		typeof error === "object" &&
		error !== null &&
		"statusCode" in error &&
		typeof error.statusCode === "number" &&
		error.statusCode >= 400 &&
		error.statusCode <= 599
	) {
		return error.statusCode;
	}

	return 500;
}

function isValidationError(error: unknown): boolean {
	return (
		typeof error === "object" &&
		error !== null &&
		"validation" in error &&
		error.validation !== undefined
	);
}

export function buildControlPlaneServer(
	options: BuildControlPlaneServerOptions = {},
): FastifyInstance {
	const logger =
		options.logger === false
			? false
			: {
					level: options.logLevel ?? "info",
					redact: {
						paths: REDACTED_LOG_PATHS,
						censor: "[REDACTED]",
					},
				};

	const server = Fastify({
		bodyLimit: options.bodyLimit ?? 1_048_576,
		logger,
		trustProxy: options.trustProxy ?? false,
	});

	const systemRouteOptions = options.readinessCheck
		? { readinessCheck: options.readinessCheck }
		: {};

	void server.register(systemRoutes, systemRouteOptions);

	server.setNotFoundHandler((request, reply) =>
		reply.code(404).send(
			apiErrorResponseSchema.parse({
				code: "ROUTE_NOT_FOUND",
				errorId: request.id,
				message: "Route not found",
			}),
		),
	);

	server.setErrorHandler((error, request, reply) => {
		const statusCode = statusCodeFromError(error);
		const validationError = isValidationError(error);
		const isServerError = statusCode >= 500;

		request.log.error(
			{ err: error, errorId: request.id, statusCode },
			"Request failed",
		);

		return reply.code(statusCode).send(
			apiErrorResponseSchema.parse({
				code: validationError
					? "INVALID_REQUEST"
					: isServerError
						? "INTERNAL_SERVER_ERROR"
						: "REQUEST_FAILED",
				errorId: request.id,
				message: validationError
					? "Request validation failed"
					: isServerError
						? "An unexpected error occurred"
						: "Request failed",
			}),
		);
	});

	return server;
}
