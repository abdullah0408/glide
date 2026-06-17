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
import { caddyService } from "./caddy.service.js";
import { dockerDeploymentService } from "./docker-deployment.service.js";
import { publicIpService } from "./public-ip.service.js";

const app = express();
const parseRawJson = express.raw({ type: "application/json", limit: "32kb" });

app.disable("x-powered-by");

app.use((_request, response, next) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "same-origin");
  next();
});

app.get("/health", (_request, response) => {
  response.json({ success: true, data: { status: "ok" } });
});

function readSignedBody(request: Request, response: Response): unknown | null {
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

  void dockerDeploymentService
    .cleanupProjectResources(projectId)
    .catch((error) => {
      logger.error("cleanup failed", { projectId, error });
    });
};

const pruneImages: RequestHandler = (request, response) => {
  const body = readSignedBody(request, response);

  if (!body || typeof body !== "object") {
    return;
  }

  const { imageTags } = body as { imageTags?: unknown };

  if (
    !Array.isArray(imageTags) ||
    imageTags.length === 0 ||
    imageTags.some((tag) => typeof tag !== "string" || !tag.trim())
  ) {
    response
      .status(400)
      .json({ error: "imageTags must be a non-empty string array" });
    return;
  }

  response.status(202).json({ success: true });

  void dockerDeploymentService.removeImages(imageTags).catch((error) => {
    logger.error("image prune failed", {
      imageTagCount: imageTags.length,
      error,
    });
  });
};

const applyCaddyDomain: RequestHandler = async (request, response) => {
  const body = readSignedBody(request, response);

  if (!body || typeof body !== "object") {
    return;
  }

  const { domain } = body as { domain?: unknown };

  if (typeof domain !== "string" || !domain) {
    response.status(400).json({ error: "domain is required" });
    return;
  }

  try {
    await caddyService.applyDomain(domain);
    response.json({ success: true });
  } catch (error) {
    logger.error("caddy domain apply failed", { domain, error });
    response.status(500).json({ error: "Failed to apply Caddy domain" });
  }
};

const applyCaddyReverseProxy: RequestHandler = async (request, response) => {
  const body = readSignedBody(request, response);

  if (!body || typeof body !== "object") {
    return;
  }

  const { domain, upstream, projectId } = body as {
    domain?: unknown;
    upstream?: unknown;
    projectId?: unknown;
  };

  if (typeof domain !== "string" || !domain) {
    response.status(400).json({ error: "domain is required" });
    return;
  }

  if (typeof upstream !== "string" || !upstream) {
    response.status(400).json({ error: "upstream is required" });
    return;
  }

  if (projectId !== undefined && typeof projectId !== "string") {
    response.status(400).json({ error: "projectId must be a string" });
    return;
  }

  try {
    await caddyService.applyReverseProxy(domain, upstream, projectId);
    response.json({ success: true });
  } catch (error) {
    logger.error("caddy reverse proxy apply failed", {
      domain,
      upstream,
      projectId,
      error,
    });
    response.status(500).json({ error: "Failed to apply Caddy reverse proxy" });
  }
};

const applyCaddyDashboardDomain: RequestHandler = async (request, response) => {
  const body = readSignedBody(request, response);

  if (!body || typeof body !== "object") {
    return;
  }

  const { domain, wildcardDomains, apiUpstream, dashboardUpstream } = body as {
    domain?: unknown;
    wildcardDomains?: unknown;
    apiUpstream?: unknown;
    dashboardUpstream?: unknown;
  };

  if (typeof domain !== "string" || !domain) {
    response.status(400).json({ error: "domain is required" });
    return;
  }

  if (
    !Array.isArray(wildcardDomains) ||
    !wildcardDomains.every((entry) => typeof entry === "string")
  ) {
    response
      .status(400)
      .json({ error: "wildcardDomains must be a string array" });
    return;
  }

  if (typeof apiUpstream !== "string" || !apiUpstream) {
    response.status(400).json({ error: "apiUpstream is required" });
    return;
  }

  if (typeof dashboardUpstream !== "string" || !dashboardUpstream) {
    response.status(400).json({ error: "dashboardUpstream is required" });
    return;
  }

  try {
    await caddyService.applyDashboardDomain({
      domain,
      wildcardDomains,
      apiUpstream,
      dashboardUpstream,
    });
    response.json({ success: true });
  } catch (error) {
    logger.error("caddy dashboard domain apply failed", {
      domain,
      wildcardDomains,
      error,
    });
    response
      .status(500)
      .json({ error: "Failed to apply Caddy dashboard domain" });
  }
};

const removeCaddyDomain: RequestHandler = async (request, response) => {
  const body = readSignedBody(request, response);

  if (!body || typeof body !== "object") {
    return;
  }

  const { domain } = body as { domain?: unknown };

  if (typeof domain !== "string" || !domain) {
    response.status(400).json({ error: "domain is required" });
    return;
  }

  try {
    const removed = await caddyService.removeDomain(domain);
    response.json({ success: true, data: { removed } });
  } catch (error) {
    logger.error("caddy domain remove failed", { domain, error });
    response.status(500).json({ error: "Failed to remove Caddy domain" });
  }
};

const getPublicIp: RequestHandler = async (request, response) => {
  const body = readSignedBody(request, response);

  if (!body || typeof body !== "object") {
    return;
  }

  try {
    const ip = await publicIpService.getServerPublicIp();
    response.json({ success: true, data: { ip } });
  } catch (error) {
    logger.error("public IP lookup failed", { error });
    response.status(500).json({ error: "Failed to resolve public IP" });
  }
};

app.post("/jobs/run", parseRawJson, runJob);
app.post("/jobs/cleanup", parseRawJson, cleanupJob);
app.post("/images/prune", parseRawJson, pruneImages);
app.post("/caddy/domain", parseRawJson, applyCaddyDomain);
app.post("/caddy/reverse-proxy", parseRawJson, applyCaddyReverseProxy);
app.post("/caddy/dashboard-domain", parseRawJson, applyCaddyDashboardDomain);
app.post("/caddy/remove-domain", parseRawJson, removeCaddyDomain);
app.post("/network/public-ip", parseRawJson, getPublicIp);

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
