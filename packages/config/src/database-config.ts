import { z } from "zod";

const databaseConfigSchema = z.object({
	DATABASE_URL: z
		.string()
		.trim()
		.min(1)
		.superRefine((value, context) => {
			try {
				const protocol = new URL(value).protocol;

				if (protocol !== "postgres:" && protocol !== "postgresql:") {
					context.addIssue({
						code: "custom",
						message: "Must be a PostgreSQL connection URL",
					});
				}
			} catch {
				context.addIssue({
					code: "custom",
					message: "Must be a valid URL",
				});
			}
		}),
});

export type DatabaseConfig = z.infer<typeof databaseConfigSchema>;

export function parseDatabaseConfig(
	environment: NodeJS.ProcessEnv,
): DatabaseConfig {
	const result = databaseConfigSchema.safeParse(environment);

	if (!result.success) {
		throw new Error("Invalid database environment configuration: DATABASE_URL");
	}

	return result.data;
}
