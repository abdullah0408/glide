import { app } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { ensureDatabaseSchema } from "./database/schema.js";
import { projectService } from "./modules/project/project.service.js";

(async () => {
  await ensureDatabaseSchema();

  app.listen(env.port, env.host, () => {
    logger.info("server listening", {
      host: env.host,
      port: env.port,
      url: `http://${env.host}:${env.port}`
    });
    void projectService.recoverQueuedDeployments().catch((error) => {
      logger.error("failed to recover queued deployments", { error });
    });
  });
})().catch((error) => {
  logger.error("server startup failed", { error });
  process.exit(1);
});
