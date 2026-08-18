import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { defineConfig } from "drizzle-kit";

const packageDirectory = dirname(fileURLToPath(import.meta.url));
const rootEnvironmentFile = resolve(packageDirectory, "../../.env");

if (existsSync(rootEnvironmentFile)) {
	loadEnvFile(rootEnvironmentFile);
}

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
	throw new Error("DATABASE_URL is required to run database commands");
}

export default defineConfig({
	dialect: "postgresql",
	dbCredentials: { url: databaseUrl },
	out: "./drizzle",
	schema: "./src/schema/index.ts",
});
