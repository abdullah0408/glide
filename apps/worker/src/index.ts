import express, { type RequestHandler } from "express";
import { env } from "./config.js";
import { logger } from "./logger.js";
import { acceptNonce, verifySignature } from "./security.js";
import { isJobRunning, runVerifiedJob } from "./job-runner.js";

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

const runJob: RequestHandler = (request, response) => {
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
    return;
  }

  if (!env.workerApiToken) {
    response.status(503).json({ error: "Worker API token is not configured" });
    return;
  }

  if (!workerId || !timestamp || !nonce || !signature) {
    response.status(401).json({ error: "Missing signature headers" });
    return;
  }

  if (workerId !== env.workerId) {
    response.status(401).json({ error: "Unknown worker" });
    return;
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
    return;
  }

  if (!acceptNonce(workerId, nonce)) {
    response.status(401).json({ error: "Replay detected" });
    return;
  }

  let body: unknown;

  try {
    body = JSON.parse(rawBody);
  } catch {
    response.status(400).json({ error: "Invalid JSON body" });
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

app.post("/jobs/run", parseRawJson, runJob);

app.listen(env.port, env.host, () => {
  logger.info("worker listening", {
    host: env.host,
    port: env.port,
    workerId: env.workerId,
  });
});
