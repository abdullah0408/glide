import {
  ApiClientError,
  apiClient,
  type ComposeJobManifest,
  type GitJobManifest,
  type JobManifest,
  type JobStatusPayload,
  type ServiceReleaseJobManifest,
  type ServiceReleaseStatusPayload,
} from "./api-client.js";
import { composeDeploymentService } from "./compose-deployment.service.js";
import { env } from "./config.js";
import { dockerDeploymentService } from "./docker-deployment.service.js";
import { healthCheckService } from "./health-check.service.js";
import { logger } from "./logger.js";

const runningJobs = new Set<string>();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown deployment failure";
}

function jobWasClosed(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    (error.status === 404 || error.status === 409)
  );
}

class DeploymentCancelledError extends Error {
  constructor() {
    super("Deployment canceled");
  }
}

async function throwIfCancelled(jobId: string): Promise<void> {
  if (await apiClient.isJobCancelled(jobId)) {
    throw new DeploymentCancelledError();
  }
}

function statusPayload(input: JobStatusPayload): JobStatusPayload {
  const payload: JobStatusPayload = {
    status: input.status,
  };

  if (input.commitSha !== undefined) {
    payload.commitSha = input.commitSha;
  }

  if (input.imageTag !== undefined) {
    payload.imageTag = input.imageTag;
  }

  if (input.containerName !== undefined) {
    payload.containerName = input.containerName;
  }

  if (input.hostPort !== undefined) {
    payload.hostPort = input.hostPort;
  }

  if (input.hostPorts !== undefined) {
    payload.hostPorts = input.hostPorts;
  }

  if (input.runtimeHost !== undefined) {
    payload.runtimeHost = input.runtimeHost;
  }

  if (input.runtimePort !== undefined) {
    payload.runtimePort = input.runtimePort;
  }

  if (input.resolvedCompose !== undefined) {
    payload.resolvedCompose = input.resolvedCompose;
  }

  if (input.error !== undefined) {
    payload.error = input.error;
  }

  if (input.finished !== undefined) {
    payload.finished = input.finished;
  }

  return payload;
}

function serviceReleaseStatusPayload(
  input: ServiceReleaseStatusPayload,
): ServiceReleaseStatusPayload {
  const payload: ServiceReleaseStatusPayload = {
    status: input.status,
  };

  if (input.commitSha !== undefined) payload.commitSha = input.commitSha;
  if (input.imageTag !== undefined) payload.imageTag = input.imageTag;
  if (input.swarmServiceName !== undefined) {
    payload.swarmServiceName = input.swarmServiceName;
  }
  if (input.runtimeHost !== undefined) payload.runtimeHost = input.runtimeHost;
  if (input.runtimePort !== undefined) payload.runtimePort = input.runtimePort;
  if (input.hostPort !== undefined) payload.hostPort = input.hostPort;
  if (input.previewDomain !== undefined) {
    payload.previewDomain = input.previewDomain;
  }
  if (input.error !== undefined) payload.error = input.error;
  if (input.finished !== undefined) payload.finished = input.finished;

  return payload;
}

async function throwIfServiceReleaseCancelled(jobId: string): Promise<void> {
  if (await apiClient.isServiceReleaseCancelled(jobId)) {
    throw new DeploymentCancelledError();
  }
}

async function waitForServiceHealth(
  job: ServiceReleaseJobManifest,
  hostPort: number,
  writeLog: (chunk: string) => Promise<void>,
): Promise<boolean> {
  const plan = healthCheckService.createPlan({
    host: "127.0.0.1",
    port: hostPort,
    path: job.healthCheckPath,
  });

  await apiClient.updateServiceReleaseStatus(
    job.id,
    serviceReleaseStatusPayload({ status: "health_checking" }),
  );
  await writeLog(
    plan.kind === "http"
      ? `\nChecking service health at ${plan.url}\n`
      : `\nChecking TCP health on ${plan.host}:${plan.port}\n`,
  );

  for (let attempt = 1; attempt <= 15; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));

    if (plan.kind === "http") {
      const ok = await fetch(plan.url, {
        signal: AbortSignal.timeout(3000),
      })
        .then((response) => response.ok)
        .catch(() => false);

      if (ok) {
        return true;
      }
    } else if (
      await healthCheckService.checkTcpReachable({
        host: plan.host,
        port: plan.port,
        timeoutMs: 3000,
      })
    ) {
      return true;
    }

    await writeLog(`Health check attempt ${attempt} failed\n`);
  }

  return false;
}

async function runGitDeployment(job: GitJobManifest): Promise<void> {
  const writeLog = (chunk: string) => apiClient.appendJobLog(job.id, chunk);

  if (job.phase === "deploy") {
    if (!job.imageTag) {
      throw new Error("Deploy phase requires an image tag");
    }

    await throwIfCancelled(job.id);
    await dockerDeploymentService.pullRuntimeImage(
      job.imageTag,
      job.registry,
      writeLog,
    );
    const container = await dockerDeploymentService.runImageContainer(
      job,
      job.imageTag,
      writeLog,
    );

    await throwIfCancelled(job.id);
    await apiClient.updateJobStatus(
      job.id,
      statusPayload({
        status: "running",
        containerName: container.containerName,
        hostPort: container.hostPort,
        finished: true,
      }),
    );
    await writeLog(`\nDeployment is running at ${container.url}\n`);
    dockerDeploymentService.followContainerLogs(
      container.containerName,
      writeLog,
    );
    return;
  }

  await throwIfCancelled(job.id);
  await apiClient.updateJobStatus(job.id, { status: "cloning" });

  const clone = await dockerDeploymentService.cloneRepository(job, writeLog);

  await throwIfCancelled(job.id);
  await apiClient.updateJobStatus(
    job.id,
    statusPayload({
      status: "building",
      commitSha: clone.commitSha,
    }),
  );

  const build = await dockerDeploymentService.buildProject(
    job,
    clone.volumeName,
    writeLog,
  );

  const imageTag = job.imageTag;

  if (imageTag) {
    const image = await dockerDeploymentService.packageRuntimeImage(
      job,
      clone.volumeName,
      imageTag,
      writeLog,
    );

    if (job.phase === "build") {
      await dockerDeploymentService.pushRuntimeImage(
        image.imageTag,
        job.registry,
        writeLog,
      );
      await apiClient.updateJobStatus(
        job.id,
        statusPayload({
          status: "deploying",
          imageTag: image.imageTag,
        }),
      );
      await writeLog("\nBuild artifact pushed; waiting for deploy server.\n");
      return;
    }

    await throwIfCancelled(job.id);
    await apiClient.updateJobStatus(
      job.id,
      statusPayload({
        status: "deploying",
        imageTag: image.imageTag,
      }),
    );
    const container = await dockerDeploymentService.runImageContainer(
      job,
      image.imageTag,
      writeLog,
    );

    await throwIfCancelled(job.id);
    await apiClient.updateJobStatus(
      job.id,
      statusPayload({
        status: "running",
        containerName: container.containerName,
        hostPort: container.hostPort,
        finished: true,
      }),
    );
    await writeLog(`\nDeployment is running at ${container.url}\n`);
    dockerDeploymentService.followContainerLogs(
      container.containerName,
      writeLog,
    );
    return;
  }

  await throwIfCancelled(job.id);
  await apiClient.updateJobStatus(
    job.id,
    statusPayload({
      status: "deploying",
      imageTag: build.imageTag,
    }),
  );

  const container = await dockerDeploymentService.runContainer(
    job,
    clone.volumeName,
    writeLog,
  );

  await throwIfCancelled(job.id);
  await apiClient.updateJobStatus(
    job.id,
    statusPayload({
      status: "running",
      containerName: container.containerName,
      hostPort: container.hostPort,
      finished: true,
    }),
  );
  await writeLog(`\nDeployment is running at ${container.url}\n`);
  dockerDeploymentService.followContainerLogs(
    container.containerName,
    writeLog,
  );
}

async function finishServiceRuntime(
  job: ServiceReleaseJobManifest,
  container: { containerName: string; hostPort: number; url: string },
  writeLog: (chunk: string) => Promise<void>,
): Promise<void> {
  await throwIfServiceReleaseCancelled(job.id);

  if (job.healthCheckPath) {
    const healthy = await waitForServiceHealth(job, container.hostPort, writeLog);

    if (!healthy) {
      throw new Error("Service health check failed");
    }

    await apiClient.updateServiceReleaseStatus(
      job.id,
      serviceReleaseStatusPayload({
        status: "healthy",
        runtimePort: container.hostPort,
        finished: true,
      }),
    );
    await writeLog(`\nService release is healthy at ${container.url}\n`);
  } else {
    await apiClient.updateServiceReleaseStatus(
      job.id,
      serviceReleaseStatusPayload({
        status: "running",
        runtimePort: container.hostPort,
        finished: true,
      }),
    );
    await writeLog(`\nService release is running at ${container.url}\n`);
  }

  dockerDeploymentService.followContainerLogs(
    container.containerName,
    writeLog,
  );
}

async function runServiceRelease(job: ServiceReleaseJobManifest): Promise<void> {
  const writeLog = (chunk: string) =>
    apiClient.appendServiceReleaseLog(job.id, chunk);
  let failureStatus: ServiceReleaseStatusPayload["status"] =
    job.phase === "deploy" ? "failed" : "build_failed";

  try {
    if (job.phase === "deploy") {
      if (!job.imageTag) {
        throw new Error("Deploy phase requires an image tag");
      }

      await throwIfServiceReleaseCancelled(job.id);
      await dockerDeploymentService.pullRuntimeImage(
        job.imageTag,
        job.registry,
        writeLog,
      );
      const container = await dockerDeploymentService.runImageContainer(
        job,
        job.imageTag,
        writeLog,
      );

      await finishServiceRuntime(job, container, writeLog);
      return;
    }

    await throwIfServiceReleaseCancelled(job.id);
    await apiClient.updateServiceReleaseStatus(job.id, { status: "building" });
    await writeLog(`\nBuilding service release with ${job.buildStrategy}\n`);

    const clone = await dockerDeploymentService.cloneRepository(job, writeLog);

    await throwIfServiceReleaseCancelled(job.id);
    await apiClient.updateServiceReleaseStatus(
      job.id,
      serviceReleaseStatusPayload({
        status: "building",
        commitSha: clone.commitSha,
      }),
    );

    await dockerDeploymentService.buildProject(job, clone.volumeName, writeLog);

    const imageTag = job.imageTag;

    if (imageTag) {
      const image = await dockerDeploymentService.packageRuntimeImage(
        job,
        clone.volumeName,
        imageTag,
        writeLog,
      );

      if (job.phase === "build") {
        await dockerDeploymentService.pushRuntimeImage(
          image.imageTag,
          job.registry,
          writeLog,
        );
        await apiClient.updateServiceReleaseStatus(
          job.id,
          serviceReleaseStatusPayload({
            status: "deploying",
            imageTag: image.imageTag,
          }),
        );
        await writeLog(
          "\nService build artifact pushed; waiting for deploy server.\n",
        );
        return;
      }

      failureStatus = "failed";
      await throwIfServiceReleaseCancelled(job.id);
      await apiClient.updateServiceReleaseStatus(
        job.id,
        serviceReleaseStatusPayload({
          status: "deploying",
          imageTag: image.imageTag,
        }),
      );
      const container = await dockerDeploymentService.runImageContainer(
        job,
        image.imageTag,
        writeLog,
      );
      await finishServiceRuntime(job, container, writeLog);
      return;
    }

    failureStatus = "failed";
    await throwIfServiceReleaseCancelled(job.id);
    await apiClient.updateServiceReleaseStatus(job.id, { status: "deploying" });
    const container = await dockerDeploymentService.runContainer(
      job,
      clone.volumeName,
      writeLog,
    );
    await finishServiceRuntime(job, container, writeLog);
  } catch (error) {
    if (error instanceof DeploymentCancelledError) {
      throw error;
    }

    const message = errorMessage(error);
    logger.error("service release failed", {
      serviceReleaseId: job.id,
      error,
    });
    await apiClient
      .appendServiceReleaseLog(job.id, `\nService release failed: ${message}\n`)
      .catch((logError) => {
        logger.warn("failed to report service release failure log", {
          serviceReleaseId: job.id,
          error: logError,
        });
      });
    await apiClient
      .updateServiceReleaseStatus(
        job.id,
        serviceReleaseStatusPayload({
          status: failureStatus,
          error: message,
          finished: true,
        }),
      )
      .catch((statusError) => {
        logger.warn("failed to report service release failure status", {
          serviceReleaseId: job.id,
          error: statusError,
        });
      });
  }
}

async function runComposeDeployment(job: ComposeJobManifest): Promise<void> {
  const writeLog = (chunk: string) => apiClient.appendJobLog(job.id, chunk);

  await throwIfCancelled(job.id);
  await apiClient.updateJobStatus(job.id, { status: "deploying" });

  const result = await composeDeploymentService.runDeployment(
    job,
    writeLog,
    env.deploymentHostPortStart,
  );

  await throwIfCancelled(job.id);
  await apiClient.updateJobStatus(
    job.id,
    statusPayload({
      status: "running",
      containerName: result.containerName,
      hostPort: result.hostPort,
      hostPorts: result.hostPorts,
      resolvedCompose: result.resolvedCompose,
      finished: true,
    }),
  );

  const portList = result.hostPorts.join(", ");
  await writeLog(`\nCompose stack running. Allocated ports: ${portList}\n`);
}

async function runDeployment(job: JobManifest): Promise<void> {
  if (job.kind === "service_release") {
    await runServiceRelease(job);
    return;
  }

  if (job.kind === "compose") {
    await runComposeDeployment(job);
    return;
  }

  await runGitDeployment(job);
}

export function isJobRunning(jobId: string): boolean {
  return runningJobs.has(jobId);
}

export async function runVerifiedJob(jobId: string): Promise<void> {
  if (runningJobs.has(jobId)) {
    return;
  }

  runningJobs.add(jobId);
  let job: JobManifest | null = null;

  try {
    job = await apiClient.fetchJobManifest(jobId);
    await runDeployment(job);
  } catch (error) {
    if (
      error instanceof ApiClientError &&
      error.status === 409 &&
      (await apiClient.isJobCancelled(jobId).catch(() => false))
    ) {
      logger.info("job was canceled before worker started", { jobId });
      return;
    }

    if (error instanceof DeploymentCancelledError) {
      if (job?.kind === "service_release") {
        await apiClient
          .appendServiceReleaseLog(jobId, "\nService release canceled\n")
          .catch((logError) => {
            logger.warn("failed to report service release cancellation log", {
              jobId,
              error: logError,
            });
          });
        await apiClient
          .updateServiceReleaseStatus(
            jobId,
            serviceReleaseStatusPayload({
              status: "stopped",
              error: "Service release canceled",
              finished: true,
            }),
          )
          .catch((statusError) => {
            logger.warn("failed to report service release cancellation status", {
              jobId,
              error: statusError,
            });
          });
      } else {
        await apiClient
          .appendJobLog(jobId, "\nDeployment canceled\n")
          .catch((logError) => {
            logger.warn("failed to report deployment cancellation log", {
              jobId,
              error: logError,
            });
          });
        await apiClient
          .updateJobStatus(
            jobId,
            statusPayload({
              status: "stopped",
              error: "Deployment canceled",
              finished: true,
            }),
          )
          .catch((statusError) => {
            logger.warn("failed to report deployment cancellation status", {
              jobId,
              error: statusError,
            });
          });
      }
      return;
    }

    const message = errorMessage(error);
    logger.error("deployment failed", { jobId, error });

    if (job && jobWasClosed(error) && job.kind === "git") {
      await dockerDeploymentService.cleanupProjectResources(job.projectId);
    }

    if (job?.kind === "service_release") {
      await apiClient
        .appendServiceReleaseLog(jobId, `\nService release failed: ${message}\n`)
        .catch((logError) => {
          logger.warn("failed to report service release failure log", {
            jobId,
            error: logError,
          });
        });
      await apiClient
        .updateServiceReleaseStatus(
          jobId,
          serviceReleaseStatusPayload({
            status: "failed",
            error: message,
            finished: true,
          }),
        )
        .catch((statusError) => {
          logger.warn("failed to report service release failure status", {
            jobId,
            error: statusError,
          });
        });
    } else {
      await apiClient
        .appendJobLog(jobId, `\nDeployment failed: ${message}\n`)
        .catch((logError) => {
          logger.warn("failed to report deployment failure log", {
            jobId,
            error: logError,
          });
        });
      await apiClient
        .updateJobStatus(
          jobId,
          statusPayload({
            status: "failed",
            error: message,
            finished: true,
          }),
        )
        .catch((statusError) => {
          logger.warn("failed to report deployment failure status", {
            jobId,
            error: statusError,
          });
        });
    }
  } finally {
    runningJobs.delete(jobId);
  }
}
