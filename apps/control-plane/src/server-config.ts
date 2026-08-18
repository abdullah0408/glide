import { z } from "zod";

const booleanEnvironmentValueSchema = z
	.enum(["true", "false"])
	.transform((value) => value === "true");

const serverConfigSchema = z.object({
	CONTROL_PLANE_BODY_LIMIT: z.coerce
		.number()
		.int()
		.positive()
		.max(10 * 1024 * 1024)
		.default(1024 * 1024),
	CONTROL_PLANE_HOST: z.string().trim().min(1).default("0.0.0.0"),
	CONTROL_PLANE_PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
	CONTROL_PLANE_TRUST_PROXY: booleanEnvironmentValueSchema.default(false),
	LOG_LEVEL: z
		.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
		.default("info"),
});

export type ServerConfig = z.infer<typeof serverConfigSchema>;

export function parseServerConfig(
	environment: NodeJS.ProcessEnv,
): ServerConfig {
	const result = serverConfigSchema.safeParse(environment);

	if (!result.success) {
		const invalidFields = [
			...new Set(
				result.error.issues.map(
					(issue) => issue.path.join(".") || "environment",
				),
			),
		];

		throw new Error(
			`Invalid control-plane environment configuration: ${invalidFields.join(", ")}`,
		);
	}

	return result.data;
}
