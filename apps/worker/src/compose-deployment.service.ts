import { execFile, spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ComposeJobManifest, WorkerComposePort } from "./api-client.js";
import { logger } from "./logger.js";

const execFileAsync = promisify(execFile);
const maxBuffer = 1024 * 1024 * 20;

type LogWriter = (chunk: string) => Promise<void>;

function writeStreamLog(
  onLog: LogWriter,
  chunk: string,
  context: Record<string, unknown>,
): void {
  void onLog(chunk).catch((error) => {
    logger.warn("failed to write streamed compose log", {
      ...context,
      error,
    });
  });
}

function safeDockerName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-");
}

function projectName(projectId: string): string {
  return `glide-${safeDockerName(projectId)}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PORT_PLACEHOLDER_PATTERN = /\$\{(GLIDE_PORT(?:_\d+)?)\}/g;

function placeholdersInCompose(yaml: string): string[] {
  const seen = new Set<string>();
  let match: RegExpExecArray | null;
  PORT_PLACEHOLDER_PATTERN.lastIndex = 0;
  while ((match = PORT_PLACEHOLDER_PATTERN.exec(yaml)) !== null) {
    if (match[1]) {
      seen.add(match[1]);
    }
  }
  return [...seen];
}

function substitutePorts(
  yaml: string,
  assignments: Map<string, number>,
): string {
  let result = yaml;
  for (const [name, port] of assignments) {
    const pattern = new RegExp(`\\$\\{${escapeRegExp(name)}\\}`, "g");
    result = result.replace(pattern, String(port));
  }
  return result;
}

function envFileContent(
  rawUserEnv: string,
  portAssignments: Map<string, number>,
): string {
  const lines: string[] = [];

  for (const [name, port] of portAssignments) {
    lines.push(`${name}=${port}`);
  }

  for (const rawLine of rawUserEnv.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    lines.push(line);
  }

  return `${lines.join("\n")}\n`;
}

async function probePort(hostPort: number): Promise<boolean> {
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
        "alpine:3.20",
        "sh",
        "-lc",
        "sleep 30",
      ],
      { maxBuffer, timeout: 1000 * 60 },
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

async function findAvailableHostPorts(
  count: number,
  startPort: number,
  onLog: LogWriter,
): Promise<number[]> {
  const ports: number[] = [];
  let candidate = Math.max(3001, startPort);

  while (ports.length < count && candidate <= 65535) {
    if (ports.includes(candidate)) {
      candidate += 1;
      continue;
    }

    if (await probePort(candidate)) {
      ports.push(candidate);
      await onLog(`Selected localhost port ${candidate}\n`);
    }

    candidate += 1;
  }

  if (ports.length < count) {
    throw new Error(`Unable to allocate ${count} free host ports`);
  }

  return ports;
}

async function runStreamingCommand(
  command: string,
  args: string[],
  onLog: LogWriter,
  options: { cwd?: string; title?: string } = {},
): Promise<void> {
  const title = options.title ?? [command, ...args].join(" ");
  await onLog(`\n\n$ ${title}\n`);
  logger.info("running compose command", { command, title });

  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      cwd: options.cwd,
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

async function dockerComposeDown(
  workspacePath: string,
  composeProject: string,
  onLog: LogWriter,
): Promise<void> {
  await runStreamingCommand(
    "docker",
    [
      "compose",
      "-p",
      composeProject,
      "-f",
      "compose.yaml",
      "--env-file",
      ".env",
      "down",
      "--remove-orphans",
    ],
    onLog,
    { cwd: workspacePath, title: `docker compose -p ${composeProject} down` },
  ).catch((error) => {
    logger.warn("compose down failed (may be first deploy)", {
      composeProject,
      error,
    });
  });
}

async function dockerComposeUp(
  workspacePath: string,
  composeProject: string,
  onLog: LogWriter,
): Promise<void> {
  await runStreamingCommand(
    "docker",
    [
      "compose",
      "-p",
      composeProject,
      "-f",
      "compose.yaml",
      "--env-file",
      ".env",
      "up",
      "-d",
      "--remove-orphans",
    ],
    onLog,
    { cwd: workspacePath, title: `docker compose -p ${composeProject} up -d` },
  );
}

function followComposeLogs(
  workspacePath: string,
  composeProject: string,
  onLog: LogWriter,
): void {
  const child = spawn(
    "docker",
    [
      "compose",
      "-p",
      composeProject,
      "-f",
      "compose.yaml",
      "--env-file",
      ".env",
      "logs",
      "-f",
      "--no-color",
      "--tail",
      "200",
    ],
    { stdio: ["ignore", "pipe", "pipe"], cwd: workspacePath },
  );

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    writeStreamLog(onLog, chunk, { composeProject, stream: "stdout" });
  });
  child.stderr.on("data", (chunk: string) => {
    writeStreamLog(onLog, chunk, { composeProject, stream: "stderr" });
  });
  child.on("error", (error) => {
    logger.warn("compose log streaming failed", { composeProject, error });
  });
}

function assignPorts(
  declaredPorts: WorkerComposePort[],
  allocated: number[],
): Map<string, number> {
  const assignments = new Map<string, number>();
  declaredPorts.forEach((port, index) => {
    const value = allocated[index];
    if (value !== undefined) {
      assignments.set(port.name, value);
    }
  });
  return assignments;
}

export const composeDeploymentService = {
  async runDeployment(
    job: ComposeJobManifest,
    onLog: LogWriter,
    deploymentHostPortStart: number,
  ): Promise<{
    hostPort: number;
    hostPorts: number[];
    resolvedCompose: string;
    containerName: string;
  }> {
    const usedPlaceholders = placeholdersInCompose(job.composeFile);

    for (const placeholder of usedPlaceholders) {
      const known = job.ports.find((entry) => entry.name === placeholder);
      if (!known) {
        throw new Error(
          `compose references \${${placeholder}} but the manifest does not declare it`,
        );
      }
    }

    await onLog(
      `\nAllocating ${job.ports.length} host port${
        job.ports.length === 1 ? "" : "s"
      } for compose stack\n`,
    );

    const allocated = await findAvailableHostPorts(
      job.ports.length,
      deploymentHostPortStart,
      onLog,
    );

    const portAssignments = assignPorts(job.ports, allocated);
    const resolvedCompose = substitutePorts(job.composeFile, portAssignments);

    const composeProject = projectName(job.projectId);
    const workspacePath = join(tmpdir(), `glide-compose-${job.id}`);

    await rm(workspacePath, { recursive: true, force: true });
    await mkdir(workspacePath, { recursive: true });
    await writeFile(
      join(workspacePath, "compose.yaml"),
      resolvedCompose,
      "utf8",
    );
    await writeFile(
      join(workspacePath, ".env"),
      envFileContent(job.environmentVariables, portAssignments),
      { encoding: "utf8", mode: 0o600 },
    );

    await onLog(
      `\nWrote resolved compose to ${workspacePath}/compose.yaml\n`,
    );

    await dockerComposeDown(workspacePath, composeProject, onLog);
    await dockerComposeUp(workspacePath, composeProject, onLog);

    followComposeLogs(workspacePath, composeProject, onLog);

    const primaryPort = allocated[0] ?? 0;

    return {
      hostPort: primaryPort,
      hostPorts: allocated,
      resolvedCompose,
      containerName: composeProject,
    };
  },
};
