import {
  ApiClientError,
  apiClient,
  type ComposeJobManifest,
  type GitJobManifest,
  type JobManifest,
  type JobStatusPayload,
} from "./api-client.js";
import { composeDeploymentService } from "./compose-deployment.service.js";
import { env } from "./config.js";
import { dockerDeploymentService } from "./docker-deployment.service.js";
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
      return;
    }

    const message = errorMessage(error);
    logger.error("deployment failed", { jobId, error });

    if (job && jobWasClosed(error) && job.kind === "git") {
      await dockerDeploymentService.cleanupProjectResources(job.projectId);
    }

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
  } finally {
    runningJobs.delete(jobId);
  }
}
