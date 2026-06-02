import express, {
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { env } from "./config.js";
import { logger } from "./logger.js";
import { acceptNonce, verifySignature } from "./security.js";
import { isJobRunning, runVerifiedJob } from "./job-runner.js";
import { apiClient } from "./api-client.js";
import { dockerDeploymentService } from "./docker-deployment.service.js";

const app = express();
const parseRawJson = express.raw({ type: "application/json", limit: "4kb" });

app.disable("x-powered-by");

app.use((_request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "same-origin");
  next();
});

app.get("/health", (_request, response) => {
  response.json({ success: true, data: { status: "ok" } });
});

function readSignedBody(
  request: Request,
  response: Response,
): unknown | null {
  const workerId = request.header("X-Glide-Worker-Id");
  const timestamp = request.header("X-Glide-Timestamp");
  const nonce = request.header("X-Glide-Nonce");
  const signature = request.header("X-Glide-Signature");
  const rawBody = Buffer.isBuffer(request.body)
    ? request.body.toString("utf8")
    : "";

  if (!env.workerSigningSecret) {
    response
      .status(503)
      .json({ error: "Worker signing secret is not configured" });
    return null;
  }

  if (!env.workerApiToken) {
    response.status(503).json({ error: "Worker API token is not configured" });
    return null;
  }

  if (!workerId || !timestamp || !nonce || !signature) {
    response.status(401).json({ error: "Missing signature headers" });
    return null;
  }

  if (workerId !== env.workerId) {
    response.status(401).json({ error: "Unknown worker" });
    return null;
  }

  const valid = verifySignature({
    secret: env.workerSigningSecret,
    method: request.method,
    path: request.path,
    timestamp,
    nonce,
    rawBody,
    signatureHeader: signature,
  });

  if (!valid) {
    response.status(401).json({ error: "Invalid signature" });
    return null;
  }

  if (!acceptNonce(workerId, nonce)) {
    response.status(401).json({ error: "Replay detected" });
    return null;
  }

  let body: unknown;

  try {
    body = JSON.parse(rawBody);
  } catch {
    response.status(400).json({ error: "Invalid JSON body" });
    return null;
  }

  return body;
}

const runJob: RequestHandler = (request, response) => {
  const body = readSignedBody(request, response);

  if (!body || typeof body !== "object") {
    return;
  }

  const { jobId } = body as { jobId?: unknown };

  if (typeof jobId !== "string" || !jobId) {
    response.status(400).json({ error: "jobId is required" });
    return;
  }

  response.status(202).json({ success: true });

  if (isJobRunning(jobId)) {
    logger.info("job is already running", { jobId });
    return;
  }

  void runVerifiedJob(jobId).catch((error) => {
    logger.error("job failed", { jobId, error });
  });
};

const cleanupJob: RequestHandler = (request, response) => {
  const body = readSignedBody(request, response);

  if (!body || typeof body !== "object") {
    return;
  }

  const { projectId } = body as { projectId?: unknown };

  if (typeof projectId !== "string" || !projectId) {
    response.status(400).json({ error: "projectId is required" });
    return;
  }

  response.status(202).json({ success: true });

  void dockerDeploymentService.cleanupProjectResources(projectId).catch((error) => {
    logger.error("cleanup failed", { projectId, error });
  });
};

app.post("/jobs/run", parseRawJson, runJob);
app.post("/jobs/cleanup", parseRawJson, cleanupJob);

app.listen(env.port, env.host, () => {
  logger.info("worker listening", {
    host: env.host,
    port: env.port,
    workerId: env.workerId,
  });
  void apiClient.sendHeartbeat().catch((error) => {
    logger.warn("worker heartbeat failed", { error });
  });
  setInterval(() => {
    void apiClient.sendHeartbeat().catch((error) => {
      logger.warn("worker heartbeat failed", { error });
    });
  }, 30000).unref();
});
