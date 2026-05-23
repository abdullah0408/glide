# Worker Push Request Security Guide

This guide describes how to secure a push-based connection where the API/control plane sends signed requests directly to a worker.

Chosen model:

```txt
Dashboard user -> API -> authorized deployment job
API -> Worker: signed POST /jobs/run
Worker -> API: logs/status/result
```

The worker does not trust a request because it reached the worker. It trusts a request only when the request has a valid signature, fresh timestamp, unused nonce, and an allowed job.

## Core Request Shape

The API sends a signed request like this:

```txt
POST
/jobs/run
1747970000
nonce_abc123
{"jobId":"deployment_123"}
```

HTTP example:

```http
POST /jobs/run HTTP/1.1
Host: worker.example.com
Content-Type: application/json
X-Glide-Worker-Id: worker_123
X-Glide-Timestamp: 1747970000
X-Glide-Nonce: nonce_abc123
X-Glide-Signature: sha256=<hmac>

{"jobId":"deployment_123"}
```

The signature covers:

```txt
HTTP method
URL path
timestamp
nonce
raw request body
```

If any of those values changes, the signature becomes invalid.

## Required Security Layers

Use all of these:

- HTTPS between API and worker.
- Worker is not publicly reachable when possible; prefer VPN/private network/firewall allowlist.
- Every worker has its own secret.
- Every request has a fresh timestamp.
- Every request has a unique nonce.
- Worker stores used nonces temporarily and rejects reuse.
- Worker only accepts structured job requests, not arbitrary shell commands.
- Worker verifies the job with the API before running it.

## Worker Secret

Each worker should have its own signing secret:

```env
GLIDE_WORKER_ID=worker_123
GLIDE_WORKER_SIGNING_SECRET=<long-random-secret>
GLIDE_API_URL=https://api.example.com
```

Do not use one global secret for all workers.

If one worker secret leaks, revoke only that worker:

```txt
WorkerCredential.revokedAt = now
```

## Signing On The API

Use HMAC-SHA256 for the first version.

```ts
import { createHmac, randomUUID } from "node:crypto";

function createSignature(input: {
  secret: string;
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  body: string;
}): string {
  const canonical = [
    input.method.toUpperCase(),
    input.path,
    input.timestamp,
    input.nonce,
    input.body,
  ].join("\n");

  return `sha256=${createHmac("sha256", input.secret)
    .update(canonical)
    .digest("hex")}`;
}

async function sendRunJobRequest(input: {
  workerUrl: string;
  workerId: string;
  workerSecret: string;
  jobId: string;
}) {
  const path = "/jobs/run";
  const method = "POST";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomUUID();
  const body = JSON.stringify({ jobId: input.jobId });
  const signature = createSignature({
    secret: input.workerSecret,
    method,
    path,
    timestamp,
    nonce,
    body,
  });

  const response = await fetch(`${input.workerUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Glide-Worker-Id": input.workerId,
      "X-Glide-Timestamp": timestamp,
      "X-Glide-Nonce": nonce,
      "X-Glide-Signature": signature,
    },
    body,
  });

  if (!response.ok) {
    throw new Error(`Worker rejected job request: ${response.status}`);
  }
}
```

Important: sign the exact body string that is sent over the network. Do not sign one JSON string and send a different serialized JSON body.

## Verifying On The Worker

The worker must verify the signature before parsing/trusting the request.

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

function safeEqualHex(expected: string, received: string): boolean {
  const left = Buffer.from(expected, "hex");
  const right = Buffer.from(received, "hex");

  return left.length === right.length && timingSafeEqual(left, right);
}

function verifySignature(input: {
  secret: string;
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  rawBody: string;
  signatureHeader: string;
}): boolean {
  const now = Math.floor(Date.now() / 1000);
  const requestTime = Number(input.timestamp);

  if (!Number.isFinite(requestTime)) {
    return false;
  }

  if (Math.abs(now - requestTime) > 300) {
    return false;
  }

  const canonical = [
    input.method.toUpperCase(),
    input.path,
    input.timestamp,
    input.nonce,
    input.rawBody,
  ].join("\n");

  const expected = createHmac("sha256", input.secret)
    .update(canonical)
    .digest("hex");

  const received = input.signatureHeader.replace(/^sha256=/, "");

  return safeEqualHex(expected, received);
}
```

The worker must use the raw request body for verification. In Express, capture the raw body:

```ts
app.use(
  express.json({
    verify: (request, _response, buffer) => {
      request.rawBody = buffer.toString("utf8");
    },
  }),
);
```

Add the `rawBody` type:

```ts
declare global {
  namespace Express {
    interface Request {
      rawBody?: string;
    }
  }
}
```

## Nonce Replay Protection

Without nonce tracking, an attacker who sees a valid request could replay the exact same request.

Store every accepted nonce for the timestamp window:

```txt
worker_123:nonce_abc123 -> expires in 5 minutes
```

Reject if the nonce already exists.

In-memory version for one worker process:

```ts
const usedNonces = new Map<string, number>();

function acceptNonce(workerId: string, nonce: string): boolean {
  const now = Math.floor(Date.now() / 1000);
  const key = `${workerId}:${nonce}`;

  for (const [storedKey, expiresAt] of usedNonces) {
    if (expiresAt <= now) {
      usedNonces.delete(storedKey);
    }
  }

  if (usedNonces.has(key)) {
    return false;
  }

  usedNonces.set(key, now + 300);
  return true;
}
```

If the worker runs multiple processes, store nonces in Redis or another shared store.

## Worker Run Endpoint

The worker endpoint should look like this:

```txt
POST /jobs/run
```

Body:

```json
{
  "jobId": "deployment_123"
}
```

Do not accept this:

```json
{
  "command": "docker run ..."
}
```

The signed request should tell the worker which job to run. It should not send arbitrary commands.

Suggested endpoint flow:

1. Read `X-Glide-Worker-Id`.
2. Read `X-Glide-Timestamp`.
3. Read `X-Glide-Nonce`.
4. Read `X-Glide-Signature`.
5. Load the worker secret for that worker id.
6. Verify timestamp freshness.
7. Verify nonce has not been used.
8. Verify HMAC signature.
9. Parse body.
10. Validate `jobId`.
11. Ask API for the job manifest.
12. Verify the job is assigned to this worker.
13. Start the deployment.

Example:

```ts
app.post("/jobs/run", async (request, response) => {
  const workerId = request.header("X-Glide-Worker-Id");
  const timestamp = request.header("X-Glide-Timestamp");
  const nonce = request.header("X-Glide-Nonce");
  const signature = request.header("X-Glide-Signature");
  const rawBody = request.rawBody ?? "";

  if (!workerId || !timestamp || !nonce || !signature) {
    response.status(401).json({ error: "Missing signature headers" });
    return;
  }

  if (workerId !== process.env.GLIDE_WORKER_ID) {
    response.status(401).json({ error: "Unknown worker" });
    return;
  }

  if (!acceptNonce(workerId, nonce)) {
    response.status(401).json({ error: "Replay detected" });
    return;
  }

  const valid = verifySignature({
    secret: process.env.GLIDE_WORKER_SIGNING_SECRET ?? "",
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

  const { jobId } = request.body as { jobId?: unknown };

  if (typeof jobId !== "string" || !jobId) {
    response.status(400).json({ error: "jobId is required" });
    return;
  }

  response.status(202).json({ success: true });

  void runVerifiedJob(jobId).catch((error) => {
    logger.error("job failed", { jobId, error });
  });
});
```

## Job Manifest Verification

Even after the signature is valid, the worker should verify the job with the API before running it.

```txt
GET /api/worker/jobs/:jobId
Authorization: Bearer <worker-api-token>
```

The API returns the job only if:

- The job exists.
- The job is assigned to this worker.
- The job is queued or runnable.
- The worker is not revoked.

Example manifest:

```json
{
  "success": true,
  "data": {
    "id": "deployment_123",
    "projectId": "project_123",
    "repositoryUrl": "https://github.com/acme/app",
    "rootDirectory": ".",
    "buildCommand": "npm run build",
    "startCommand": "npm run start",
    "environmentVariables": "NODE_ENV=production",
    "port": 3000
  }
}
```

This gives the worker a second check. A valid signed request can start only a job that the API says this worker may run.

## Reporting Logs And Status

The worker reports back to the API with its worker API token:

```txt
POST /api/worker/jobs/:jobId/status
Authorization: Bearer <worker-api-token>
```

```json
{
  "status": "building"
}
```

```txt
POST /api/worker/jobs/:jobId/logs
Authorization: Bearer <worker-api-token>
```

```json
{
  "seq": 42,
  "chunk": "Installing dependencies...\n",
  "stream": "stdout"
}
```

The API must verify:

- Worker token is valid.
- Worker is not revoked.
- Job belongs to that worker.
- Job is not already finished.

## If Someone Reads A Valid Request

If an attacker sees:

```txt
X-Glide-Timestamp: 1747970000
X-Glide-Nonce: nonce_abc123
X-Glide-Signature: sha256=...
{"jobId":"deployment_123"}
```

They can try to resend the exact same request.

The worker rejects it because:

```txt
nonce_abc123 was already used
```

If they change the body, timestamp, nonce, method, or path, the old signature no longer matches.

## If Someone Gets The Worker Secret

If the worker signing secret leaks, that worker identity is compromised.

Mitigations:

- Use one secret per worker.
- Keep workers behind VPN/firewall where possible.
- Allow immediate credential revocation.
- Rotate worker secrets.
- Require the worker to fetch and verify the job manifest before running.
- API returns only jobs assigned to that worker.
- Worker never accepts arbitrary commands.

## Network Recommendations

Best:

```txt
API -> private network/VPN -> worker
```

Good:

```txt
API -> public HTTPS -> worker
worker verifies HMAC signature + timestamp + nonce
firewall allows only trusted API IPs when possible
```

Avoid:

```txt
public HTTP worker endpoint
shared global worker secret
arbitrary command payloads
no nonce replay cache
```

## Minimum MVP Checklist

- [ ] Worker exposes `POST /jobs/run`.
- [ ] API signs `method + path + timestamp + nonce + rawBody`.
- [ ] Worker verifies `X-Glide-Signature`.
- [ ] Worker rejects timestamps older than 5 minutes.
- [ ] Worker rejects reused nonces.
- [ ] Worker only accepts `{ "jobId": "..." }`.
- [ ] Worker fetches the job manifest from the API before running.
- [ ] API verifies the job is assigned to that worker.
- [ ] Worker reports logs/status to API with a worker token.
- [ ] HTTPS is required.
- [ ] Each worker has a unique secret.
- [ ] Secrets can be revoked and rotated.

## Later Hardening

- [ ] Use mTLS between API and worker.
- [ ] Use Ed25519 signatures instead of HMAC, so API stores private key and worker stores public key.
- [ ] Add short-lived one-job run tokens.
- [ ] Store nonce replay cache in Redis.
- [ ] Add firewall/VPN rules for worker ingress.
- [ ] Add worker IP and version audit logs.
- [ ] Add suspicious replay/signature failure alerts.

