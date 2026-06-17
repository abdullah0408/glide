import { execFile, spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { env } from "./config.js";
import { logger } from "./logger.js";
import type {
  GitJobManifest,
  ServiceReleaseJobManifest,
  WorkerRegistryConfig,
} from "./api-client.js";

const execFileAsync = promisify(execFile);
const maxBuffer = 1024 * 1024 * 20;
const appMountPath = "/workspace/app";
const workspaceMountPath = "/workspace";

type LogWriter = (chunk: string) => Promise<void>;

type DockerJobManifest = GitJobManifest | ServiceReleaseJobManifest;

type CommandOptions = {
  title?: string;
  env?: Record<string, string>;
};

function writeStreamLog(
  onLog: LogWriter,
  chunk: string,
  context: Record<string, unknown>,
): void {
  void onLog(chunk).catch((error) => {
    logger.warn("failed to write streamed deployment log", {
      ...context,
      error,
    });
  });
}

function formatCommand(command: string, args: string[]): string {
  return [command, ...args].join(" ");
}

function safeDockerName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-");
}

function rootDirectoryScript(): string[] {
  return [
    `APP_DIR="${appMountPath}"`,
    `if [ "$ROOT_DIRECTORY" != "." ]; then APP_DIR="$APP_DIR/$ROOT_DIRECTORY"; fi`,
    `if [ ! -d "$APP_DIR" ]; then echo "Root directory not found: $APP_DIR"; exit 1; fi`,
  ];
}

function installGitScript(): string {
  return [
    "if command -v apk >/dev/null 2>&1; then",
    "  apk add --no-cache git",
    "elif command -v apt-get >/dev/null 2>&1; then",
    "  apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*",
    "else",
    '  echo "No supported package manager found for installing git"',
    "  exit 1",
    "fi",
  ].join("\n");
}

function runWithHeartbeatScript(): string {
  return [
    "run_with_heartbeat() {",
    '  title="$1"',
    "  shift",
    '  echo "$title"',
    '  "$@" &',
    "  command_pid=$!",
    '  while kill -0 "$command_pid" >/dev/null 2>&1; do',
    "    sleep 20",
    '    if kill -0 "$command_pid" >/dev/null 2>&1; then',
    '      echo "Still running: $title"',
    "    fi",
    "  done",
    '  wait "$command_pid"',
    "}",
  ].join("\n");
}

function installScript(): string[] {
  return [
    runWithHeartbeatScript(),
    `INSTALL_DIR="$APP_DIR"`,
    `if [ -f "$APP_DIR/pnpm-lock.yaml" ] || [ -f "$APP_DIR/yarn.lock" ] || [ -f "$APP_DIR/package-lock.json" ] || [ -f "$APP_DIR/package.json" ]; then`,
    `  INSTALL_DIR="$APP_DIR"`,
    `elif [ -f "${appMountPath}/pnpm-lock.yaml" ] || [ -f "${appMountPath}/yarn.lock" ] || [ -f "${appMountPath}/package-lock.json" ] || [ -f "${appMountPath}/package.json" ]; then`,
    `  INSTALL_DIR="${appMountPath}"`,
    "fi",
    `cd "$INSTALL_DIR"`,
    `echo "Installing dependencies in $INSTALL_DIR"`,
    "if [ -f pnpm-lock.yaml ]; then",
    '  run_with_heartbeat "Running pnpm install --frozen-lockfile" pnpm install --frozen-lockfile',
    "elif [ -f yarn.lock ]; then",
    '  run_with_heartbeat "Running yarn install --frozen-lockfile" yarn install --frozen-lockfile',
    "elif [ -f package-lock.json ]; then",
    '  run_with_heartbeat "Running npm ci --no-audit --no-fund --foreground-scripts" npm ci --no-audit --no-fund --foreground-scripts',
    "else",
    '  run_with_heartbeat "Running npm install --no-audit --no-fund --foreground-scripts" npm install --no-audit --no-fund --foreground-scripts',
    "fi",
    'echo "Dependency installation finished"',
  ];
}

function cloneScript(): string {
  return [
    "set -eu",
    `echo "Preparing ${env.deploymentNodeImage} deployment workspace"`,
    installGitScript(),
    `rm -rf "${appMountPath}" "${workspaceMountPath}/commit-sha"`,
    `git clone --depth 1 "$GIT_REPOSITORY_URL" "${appMountPath}"`,
    `if [ -n "\${GIT_REF:-}" ]; then`,
    `  echo "Checking out Git ref $GIT_REF"`,
    `  git -C "${appMountPath}" fetch --depth 1 origin "$GIT_REF" || true`,
    `  git -C "${appMountPath}" checkout --detach "$GIT_REF" || git -C "${appMountPath}" checkout "$GIT_REF"`,
    `fi`,
    `git -C "${appMountPath}" rev-parse HEAD | tee "${workspaceMountPath}/commit-sha"`,
  ].join("\n");
}

function githubCloneUrlWithToken(
  repositoryUrl: string,
  token?: string,
): string {
  if (!token) {
    return repositoryUrl;
  }

  try {
    const url = new URL(repositoryUrl);

    if (url.protocol !== "https:" || url.hostname !== "github.com") {
      return repositoryUrl;
    }

    const path = url.pathname.replace(/\/+$/, "");

    if (!/^\/[^/]+\/[^/]+(?:\.git)?$/.test(path)) {
      return repositoryUrl;
    }

    url.username = "x-access-token";
    url.password = token;
    url.pathname = path.endsWith(".git") ? path : `${path}.git`;
    url.search = "";
    url.hash = "";

    return url.toString();
  } catch {
    return repositoryUrl;
  }
}

function redactSecret(value: string, secret?: string): string {
  if (!secret) {
    return value;
  }

  return value
    .split(secret)
    .join("[redacted]")
    .split(encodeURIComponent(secret))
    .join("[redacted]");
}

function buildScript(): string {
  return [
    "set -eu",
    installGitScript(),
    "corepack enable",
    ...rootDirectoryScript(),
    ...installScript(),
    `cd "$APP_DIR"`,
    `echo "Running build command: $BUILD_COMMAND"`,
    `sh -lc "$BUILD_COMMAND"`,
    `echo "Build finished"`,
  ].join("\n");
}

function runtimeScript(): string {
  return [
    "set -eu",
    "corepack enable",
    ...rootDirectoryScript(),
    `cd "$APP_DIR"`,
    `echo "Starting app on 0.0.0.0:$PORT"`,
    `exec sh -lc "$START_COMMAND"`,
  ].join("\n");
}

function dockerLabels(job: DockerJobManifest): string[] {
  const labels = [
    "--label",
    `glide.project-id=${job.projectId}`,
    "--label",
    `glide.deployment-id=${job.id}`,
  ];

  if (job.kind === "service_release") {
    labels.push(
      "--label",
      `glide.environment-id=${job.environmentId}`,
      "--label",
      `glide.release-group-id=${job.releaseGroupId}`,
      "--label",
      `glide.project-service-id=${job.projectServiceId}`,
      "--label",
      `glide.service-release-id=${job.id}`,
    );
  }

  return labels;
}

function runtimeContainerKey(job: DockerJobManifest): string {
  if (job.kind === "service_release") {
    return `${job.projectId}-${job.projectServiceId}`;
  }

  return job.projectId;
}

function runtimeImageDockerfile(job: DockerJobManifest): string {
  return [
    `FROM ${env.deploymentNodeImage}`,
    `LABEL glide.project-id="${job.projectId}"`,
    `LABEL glide.deployment-id="${job.id}"`,
    ...(job.kind === "service_release"
      ? [
          `LABEL glide.environment-id="${job.environmentId}"`,
          `LABEL glide.release-group-id="${job.releaseGroupId}"`,
          `LABEL glide.project-service-id="${job.projectServiceId}"`,
          `LABEL glide.service-release-id="${job.id}"`,
        ]
      : []),
    "WORKDIR /workspace",
    "COPY workspace /workspace",
    "ENV HOSTNAME=0.0.0.0",
    "ENV NEXT_TELEMETRY_DISABLED=1",
    `ENV ROOT_DIRECTORY=${JSON.stringify(job.rootDirectory)}`,
    `ENV PORT=${JSON.stringify(String(job.port))}`,
    `ENV START_COMMAND=${JSON.stringify(job.startCommand)}`,
    'CMD ["sh", "-lc", "APP_DIR=/workspace/app; if [ \\"$ROOT_DIRECTORY\\" != . ]; then APP_DIR=\\"$APP_DIR/$ROOT_DIRECTORY\\"; fi; cd \\"$APP_DIR\\"; exec sh -lc \\"$START_COMMAND\\""]',
    "",
  ].join("\n");
}

function parseEnvironmentVariables(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

function environmentArgs(entries: string[]): string[] {
  return entries.flatMap((entry) => ["-e", entry]);
}

function appEnvironment(job: DockerJobManifest, command: string): string[] {
  return [
    ...parseEnvironmentVariables(job.environmentVariables),
    `PORT=${job.port}`,
    "HOSTNAME=0.0.0.0",
    "NEXT_TELEMETRY_DISABLED=1",
    command,
  ];
}

async function runStreamingCommand(
  command: string,
  args: string[],
  onLog: LogWriter,
  options: CommandOptions = {},
): Promise<void> {
  const title = options.title ?? formatCommand(command, args);
  logger.info("running deployment command", { command, title });
  await onLog(`\n\n$ ${title}\n`);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: options.env ? { ...process.env, ...options.env } : process.env,
    });

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      writeStreamLog(onLog, chunk, { command, title, stream: "stdout" });
    });
    child.stderr.on("data", (chunk: string) => {
      writeStreamLog(onLog, chunk, { command, title, stream: "stderr" });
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

async function readCommand(command: string, args: string[]): Promise<string> {
  const result = await execFileAsync(command, args, {
    maxBuffer,
    timeout: 1000 * 60,
  });

  return result.stdout.trim();
}

async function dockerLogin(
  registry: WorkerRegistryConfig | null,
  onLog: LogWriter,
): Promise<void> {
  if (!registry?.host || !registry.username || !registry.password) {
    return;
  }

  await onLog(`\nLogging in to Docker registry ${registry.host}\n`);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      "docker",
      ["login", registry.host, "-u", registry.username, "--password-stdin"],
      {
        stdio: ["pipe", "pipe", "pipe"],
      },
    );

    child.stdin.end(`${registry.password}\n`);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      writeStreamLog(onLog, chunk, {
        command: "docker login",
        stream: "stdout",
      });
    });
    child.stderr.on("data", (chunk: string) => {
      writeStreamLog(onLog, chunk, {
        command: "docker login",
        stream: "stderr",
      });
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else
        reject(new Error(`docker login exited with code ${code ?? "unknown"}`));
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function ensureContainerStarted(
  containerName: string,
  onLog: LogWriter,
): Promise<void> {
  await sleep(1500);

  const running = await readCommand("docker", [
    "inspect",
    "-f",
    "{{.State.Running}}",
    containerName,
  ]);

  if (running === "true") {
    return;
  }

  const logs = await readCommand("docker", [
    "logs",
    "--tail",
    "120",
    containerName,
  ]).catch(() => "");

  if (logs) {
    await onLog(`\nRuntime container exited during startup:\n${logs}\n`);
  }

  throw new Error("Runtime container exited during startup");
}

async function portIsAvailable(hostPort: number): Promise<boolean> {
  const probeName = `glide-port-probe-${hostPort}-${Date.now()}`;
  let probeContainer = "";

  try {
    const result = await execFileAsync(
      "docker",
      [
        "run",
        "--rm",
        "-d",
        "--name",
        probeName,
        "-p",
        `${hostPort}:3000`,
        env.deploymentNodeImage,
        "sh",
        "-lc",
        "sleep 30",
      ],
      {
        maxBuffer,
        timeout: 1000 * 60,
      },
    );
    probeContainer = result.stdout.trim();
    return true;
  } catch {
    return false;
  } finally {
    await execFileAsync("docker", ["rm", "-f", probeContainer || probeName], {
      maxBuffer,
    }).catch(() => undefined);
  }
}

async function findAvailableHostPort(onLog: LogWriter): Promise<number> {
  const firstPort = Math.max(3001, env.deploymentHostPortStart);

  for (let hostPort = firstPort; hostPort <= 65535; hostPort += 1) {
    if (await portIsAvailable(hostPort)) {
      await onLog(`\nSelected localhost port ${hostPort}\n`);
      return hostPort;
    }
  }

  throw new Error(`No available localhost ports found after ${firstPort - 1}`);
}

export const dockerDeploymentService = {
  volumeName(projectId: string, deploymentId: string): string {
    return `glide-repo-${safeDockerName(projectId)}-${safeDockerName(
      deploymentId,
    )}`;
  },

  containerName(projectId: string): string {
    return `glide-app-${safeDockerName(projectId)}`;
  },

  builderName(deploymentId: string): string {
    return `glide-builder-${safeDockerName(deploymentId)}`;
  },

  async cleanupProjectResources(projectId: string): Promise<void> {
    const containerList = await execFileAsync(
      "docker",
      ["ps", "-aq", "--filter", `label=glide.project-id=${projectId}`],
      {
        maxBuffer,
        timeout: 30000,
      },
    ).catch((error) => {
      logger.warn("failed to list project containers for cleanup", {
        projectId,
        error,
      });
      return null;
    });

    const containerNames =
      containerList?.stdout
        .split("\n")
        .map((name) => name.trim())
        .filter(Boolean) ?? [];

    if (containerNames.length > 0) {
      await execFileAsync("docker", ["rm", "-f", ...containerNames], {
        maxBuffer,
        timeout: 30000,
      }).catch((error) => {
        logger.warn("failed to remove project containers during cleanup", {
          projectId,
          containerNames,
          error,
        });
      });
    }

    const volumeList = await execFileAsync(
      "docker",
      ["volume", "ls", "-q", "--filter", `label=glide.project-id=${projectId}`],
      {
        maxBuffer,
        timeout: 30000,
      },
    ).catch((error) => {
      logger.warn("failed to list project volumes for cleanup", {
        projectId,
        error,
      });
      return null;
    });

    const volumeNames =
      volumeList?.stdout
        .split("\n")
        .map((name) => name.trim())
        .filter(Boolean) ?? [];

    if (volumeNames.length > 0) {
      await execFileAsync("docker", ["volume", "rm", "-f", ...volumeNames], {
        maxBuffer,
        timeout: 30000,
      }).catch((error) => {
        logger.warn("failed to remove project volumes during cleanup", {
          projectId,
          volumeNames,
          error,
        });
      });
    }

    const imageList = await execFileAsync(
      "docker",
      ["images", "-q", "--filter", `label=glide.project-id=${projectId}`],
      {
        maxBuffer,
        timeout: 30000,
      },
    ).catch((error) => {
      logger.warn("failed to list project images for cleanup", {
        projectId,
        error,
      });
      return null;
    });

    const imageIds =
      imageList?.stdout
        .split("\n")
        .map((name) => name.trim())
        .filter(Boolean) ?? [];

    if (imageIds.length > 0) {
      await execFileAsync("docker", ["rmi", "-f", ...imageIds], {
        maxBuffer,
        timeout: 30000,
      }).catch((error) => {
        logger.warn("failed to remove project images during cleanup", {
          projectId,
          imageIds,
          error,
        });
      });
    }
  },

  async removeImages(imageTags: string[]): Promise<void> {
    const uniqueImageTags = [
      ...new Set(imageTags.map((tag) => tag.trim()).filter(Boolean)),
    ];

    if (uniqueImageTags.length === 0) {
      return;
    }

    await execFileAsync("docker", ["rmi", "-f", ...uniqueImageTags], {
      maxBuffer,
      timeout: 60000,
    }).catch((error) => {
      logger.warn("failed to remove retained docker images", {
        imageTags: uniqueImageTags,
        error,
      });
    });
  },

  async cloneRepository(
    job: DockerJobManifest,
    onLog: LogWriter,
  ): Promise<{ volumeName: string; commitSha: string }> {
    const volumeName = this.volumeName(job.projectId, job.id);
    const repositoryUrl = githubCloneUrlWithToken(
      job.repositoryUrl,
      job.cloneToken,
    );
    const cloneLog: LogWriter = (chunk) =>
      onLog(redactSecret(chunk, job.cloneToken));

    await onLog(`\nCreating clean deployment volume ${volumeName}\n`);
    await execFileAsync("docker", ["volume", "rm", "-f", volumeName], {
      maxBuffer,
    }).catch(() => undefined);
    await execFileAsync(
      "docker",
      ["volume", "create", ...dockerLabels(job), volumeName],
      { maxBuffer },
    );

    await runStreamingCommand(
      "docker",
      [
        "run",
        "--rm",
        "--name",
        this.builderName(job.id),
        "-v",
        `${volumeName}:${workspaceMountPath}`,
        "-e",
        "GIT_REPOSITORY_URL",
        "-e",
        "GIT_REF",
        env.deploymentNodeImage,
        "sh",
        "-lc",
        cloneScript(),
      ],
      cloneLog,
      {
        title: `docker run ${env.deploymentNodeImage} clone ${job.repositoryUrl}`,
        env: {
          GIT_REPOSITORY_URL: repositoryUrl,
          GIT_REF: job.gitRef ?? "",
        },
      },
    );

    const commitSha = await readCommand("docker", [
      "run",
      "--rm",
      "-v",
      `${volumeName}:${workspaceMountPath}`,
      env.deploymentNodeImage,
      "sh",
      "-lc",
      `cat "${workspaceMountPath}/commit-sha"`,
    ]);
    await onLog(`\nResolved commit ${commitSha}\n`);

    return {
      volumeName,
      commitSha,
    };
  },

  async buildProject(
    job: DockerJobManifest,
    volumeName: string,
    onLog: LogWriter,
  ): Promise<{ imageTag: string }> {
    await runStreamingCommand(
      "docker",
      [
        "run",
        "--rm",
        "--name",
        this.builderName(job.id),
        "-v",
        `${volumeName}:${workspaceMountPath}`,
        "-e",
        `ROOT_DIRECTORY=${job.rootDirectory}`,
        ...environmentArgs(
          appEnvironment(job, `BUILD_COMMAND=${job.buildCommand}`),
        ),
        env.deploymentNodeImage,
        "sh",
        "-lc",
        buildScript(),
      ],
      onLog,
      {
        title: `docker run ${env.deploymentNodeImage} build ${job.buildCommand}`,
      },
    );

    return {
      imageTag: env.deploymentNodeImage,
    };
  },

  async packageRuntimeImage(
    job: DockerJobManifest,
    volumeName: string,
    imageTag: string,
    onLog: LogWriter,
  ): Promise<{ imageTag: string }> {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "glide-build-"));
    const exportName = `glide-export-${safeDockerName(job.id)}`;

    try {
      await onLog(`\nPackaging runtime image ${imageTag}\n`);
      await fs.mkdir(path.join(tempDir, "workspace"), { recursive: true });
      await fs.writeFile(
        path.join(tempDir, "Dockerfile"),
        runtimeImageDockerfile(job),
      );
      await execFileAsync("docker", ["rm", "-f", exportName], {
        maxBuffer,
      }).catch(() => undefined);
      await execFileAsync(
        "docker",
        [
          "create",
          "--name",
          exportName,
          "-v",
          `${volumeName}:${workspaceMountPath}:ro`,
          env.deploymentNodeImage,
          "sh",
          "-lc",
          "true",
        ],
        { maxBuffer },
      );
      await runStreamingCommand(
        "docker",
        [
          "cp",
          `${exportName}:${workspaceMountPath}/.`,
          path.join(tempDir, "workspace"),
        ],
        onLog,
        { title: "docker cp built workspace into image context" },
      );
      await runStreamingCommand(
        "docker",
        ["build", "-t", imageTag, tempDir],
        onLog,
        { title: `docker build runtime image ${imageTag}` },
      );

      return { imageTag };
    } finally {
      await execFileAsync("docker", ["rm", "-f", exportName], {
        maxBuffer,
      }).catch(() => undefined);
      await fs
        .rm(tempDir, { force: true, recursive: true })
        .catch(() => undefined);
    }
  },

  async pushRuntimeImage(
    imageTag: string,
    registry: WorkerRegistryConfig | null,
    onLog: LogWriter,
  ): Promise<void> {
    await dockerLogin(registry, onLog);
    await runStreamingCommand("docker", ["push", imageTag], onLog, {
      title: `docker push ${imageTag}`,
    });
  },

  async pullRuntimeImage(
    imageTag: string,
    registry: WorkerRegistryConfig | null,
    onLog: LogWriter,
  ): Promise<void> {
    await dockerLogin(registry, onLog);
    await runStreamingCommand("docker", ["pull", imageTag], onLog, {
      title: `docker pull ${imageTag}`,
    });
  },

  async runContainer(
    job: DockerJobManifest,
    volumeName: string,
    onLog: LogWriter,
  ): Promise<{ containerName: string; hostPort: number; url: string }> {
    const containerName = this.containerName(runtimeContainerKey(job));
    await onLog(
      `\nRemoving previous container ${containerName} if it exists\n`,
    );
    await execFileAsync("docker", ["rm", "-f", containerName], {
      maxBuffer,
    }).catch(() => undefined);

    const hostPort = await findAvailableHostPort(onLog);

    await runStreamingCommand(
      "docker",
      [
        "run",
        "-d",
        "--name",
        containerName,
        ...dockerLabels(job),
        "-p",
        `${hostPort}:${job.port}`,
        "-v",
        `${volumeName}:${workspaceMountPath}`,
        "-e",
        `ROOT_DIRECTORY=${job.rootDirectory}`,
        ...environmentArgs(
          appEnvironment(job, `START_COMMAND=${job.startCommand}`),
        ),
        env.deploymentNodeImage,
        "sh",
        "-lc",
        runtimeScript(),
      ],
      onLog,
      {
        title: `docker run -d --name ${containerName} -p ${hostPort}:${job.port} ${env.deploymentNodeImage}`,
      },
    );

    await ensureContainerStarted(containerName, onLog);

    return {
      containerName,
      hostPort,
      url: `http://localhost:${hostPort}`,
    };
  },

  async runImageContainer(
    job: DockerJobManifest,
    imageTag: string,
    onLog: LogWriter,
  ): Promise<{ containerName: string; hostPort: number; url: string }> {
    const containerName = this.containerName(runtimeContainerKey(job));
    await onLog(
      `\nRemoving previous container ${containerName} if it exists\n`,
    );
    await execFileAsync("docker", ["rm", "-f", containerName], {
      maxBuffer,
    }).catch(() => undefined);

    const hostPort = await findAvailableHostPort(onLog);

    await runStreamingCommand(
      "docker",
      [
        "run",
        "-d",
        "--name",
        containerName,
        ...dockerLabels(job),
        "-p",
        `${hostPort}:${job.port}`,
        ...environmentArgs(
          appEnvironment(job, `START_COMMAND=${job.startCommand}`),
        ),
        imageTag,
      ],
      onLog,
      {
        title: `docker run -d --name ${containerName} -p ${hostPort}:${job.port} ${imageTag}`,
      },
    );

    await ensureContainerStarted(containerName, onLog);

    return {
      containerName,
      hostPort,
      url: `http://localhost:${hostPort}`,
    };
  },

  followContainerLogs(containerName: string, onLog: LogWriter): void {
    const child = spawn(
      "docker",
      ["logs", "-f", "--tail", "200", containerName],
      {
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      writeStreamLog(onLog, chunk, { containerName, stream: "stdout" });
    });
    child.stderr.on("data", (chunk: string) => {
      writeStreamLog(onLog, chunk, { containerName, stream: "stderr" });
    });
    child.on("error", (error) => {
      logger.warn("failed to stream runtime container logs", {
        containerName,
        error,
      });
    });
  },
};
