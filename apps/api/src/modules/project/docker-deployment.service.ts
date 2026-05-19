import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import type { ProjectRecord } from "./project.types.js";

const execFileAsync = promisify(execFile);
const maxBuffer = 1024 * 1024 * 20;

type LogWriter = (chunk: string) => Promise<void>;

function formatCommand(command: string, args: string[]): string {
  return [command, ...args].join(" ");
}

async function runStreamingCommand(
  command: string,
  args: string[],
  onLog: LogWriter,
  cwd?: string
): Promise<void> {
  const title = formatCommand(command, args);
  logger.info("running deployment command", { command, args, cwd });
  await onLog(`\n\n$ ${title}\n`);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"]
    });

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      void onLog(chunk);
    });
    child.stderr.on("data", (chunk: string) => {
      void onLog(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`${title} exited with code ${code ?? "unknown"}`));
    });
  });
}

async function readCommand(
  command: string,
  args: string[],
  cwd?: string
): Promise<string> {
  const result = await execFileAsync(command, args, {
    cwd,
    maxBuffer,
    timeout: 1000 * 60
  });

  return result.stdout.trim();
}

function dockerfileFor(project: ProjectRecord): string {
  return [
    "FROM node:22-alpine AS runner",
    "WORKDIR /workspace",
    "RUN corepack enable",
    "COPY . .",
    `WORKDIR /workspace/${project.rootDirectory}`,
    "ARG BUILD_COMMAND",
    "ARG START_COMMAND",
    "ENV NODE_ENV=production",
    "ENV PORT=3000",
    "ENV HOSTNAME=0.0.0.0",
    "ENV START_COMMAND=${START_COMMAND}",
    "RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; elif [ -f yarn.lock ]; then yarn install --frozen-lockfile; elif [ -f package-lock.json ]; then npm ci; else npm install; fi",
    "RUN ${BUILD_COMMAND}",
    "EXPOSE 3000",
    "CMD [\"sh\", \"-c\", \"$START_COMMAND\"]",
    ""
  ].join("\n");
}

export const dockerDeploymentService = {
  repoPath(projectId: string, deploymentId: string): string {
    return path.resolve(env.deploymentReposDir, projectId, deploymentId);
  },

  imageTag(projectId: string, deploymentId: string): string {
    return `glide-${projectId.toLowerCase()}:${deploymentId.toLowerCase()}`;
  },

  containerName(projectId: string): string {
    return `glide-app-${projectId.toLowerCase()}`;
  },

  async cloneRepository(
    project: ProjectRecord,
    deploymentId: string,
    onLog: LogWriter
  ) {
    const repoPath = this.repoPath(project.id, deploymentId);
    await fs.rm(repoPath, { recursive: true, force: true });
    await fs.mkdir(path.dirname(repoPath), { recursive: true });

    await runStreamingCommand(
      "git",
      ["clone", "--depth", "1", project.repositoryUrl, repoPath],
      onLog
    );

    const commitSha = await readCommand("git", ["rev-parse", "HEAD"], repoPath);
    await onLog(`\nResolved commit ${commitSha}\n`);

    return {
      repoPath,
      commitSha
    };
  },

  async buildImage(
    project: ProjectRecord,
    deploymentId: string,
    repoPath: string,
    onLog: LogWriter
  ) {
    const dockerfilePath = path.join(repoPath, ".glide.Dockerfile");
    const imageTag = this.imageTag(project.id, deploymentId);
    await fs.writeFile(dockerfilePath, dockerfileFor(project));
    await onLog(`\nGenerated Dockerfile at ${dockerfilePath}\n`);

    await runStreamingCommand(
      "docker",
      [
        "build",
        "--progress",
        "plain",
        "-f",
        dockerfilePath,
        "--build-arg",
        `BUILD_COMMAND=${project.buildCommand}`,
        "--build-arg",
        `START_COMMAND=${project.startCommand}`,
        "-t",
        imageTag,
        repoPath
      ],
      onLog
    );

    return {
      imageTag
    };
  },

  async runContainer(
    project: ProjectRecord,
    imageTag: string,
    onLog: LogWriter
  ) {
    const containerName = this.containerName(project.id);
    await onLog(`\nRemoving previous container ${containerName} if it exists\n`);
    await execFileAsync("docker", ["rm", "-f", containerName], {
      maxBuffer
    }).catch(() => undefined);

    await runStreamingCommand(
      "docker",
      [
        "run",
        "-d",
        "--name",
        containerName,
        "--network",
        env.deploymentDockerNetwork,
        "-e",
        `PORT=${project.port}`,
        "-e",
        "HOSTNAME=0.0.0.0",
        imageTag
      ],
      onLog
    );

    return {
      containerName,
      upstream: `${containerName}:${project.port}`
    };
  }
};
