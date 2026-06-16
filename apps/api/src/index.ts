import { createServer } from "node:http";
import { app } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { ensureDatabaseSchema } from "./database/schema.js";
import { logRetentionService } from "./modules/project/log-retention.service.js";
import { projectService } from "./modules/project/project.service.js";
import { serverNodeService } from "./modules/server-node/server-node.service.js";
import { settingsService } from "./modules/settings/settings.service.js";
import { createWebSocketServer } from "./modules/websocket/ws-server.js";

(async () => {
  await ensureDatabaseSchema();
  const localNode = await serverNodeService.ensureLocalNode();
  await settingsService.ensureDeploymentDefaults(localNode?.id ?? null);

  const server = createServer(app);
  createWebSocketServer(server);

  server.listen(env.port, env.host, () => {
    logger.info("server listening", {
      host: env.host,
      port: env.port,
      url: `http://${env.host}:${env.port}`
    });
    void projectService.recoverQueuedDeployments().catch((error) => {
      logger.error("failed to recover queued deployments", { error });
    });
    logRetentionService.start();
  });
})().catch((error) => {
  logger.error("server startup failed", { error });
  process.exit(1);
});
