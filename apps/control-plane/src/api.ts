import { buildControlPlaneServer } from "./app.js";
import { parseServerConfig } from "./server-config.js";

const config = parseServerConfig(process.env);
const server = buildControlPlaneServer({
	bodyLimit: config.CONTROL_PLANE_BODY_LIMIT,
	logLevel: config.LOG_LEVEL,
	trustProxy: config.CONTROL_PLANE_TRUST_PROXY,
});

let shutdownStarted = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
	if (shutdownStarted) {
		return;
	}

	shutdownStarted = true;
	server.log.info({ signal }, "Graceful shutdown requested");
	await server.close();
}

function requestShutdown(signal: NodeJS.Signals): void {
	void shutdown(signal).catch((err: unknown) => {
		server.log.error({ err, signal }, "Graceful shutdown failed");
		process.exitCode = 1;
	});
}

process.once("SIGINT", requestShutdown); // Handle Ctrl+C
process.once("SIGTERM", requestShutdown); // Handle termination signal from process manager (e.g., systemd, Docker, Kubernetes)

try {
	await server.listen({
		host: config.CONTROL_PLANE_HOST,
		port: config.CONTROL_PLANE_PORT,
	});
} catch (err: unknown) {
	server.log.fatal({ err }, "Control-plane API failed to start");
	process.exitCode = 1;
	await server.close();
}
