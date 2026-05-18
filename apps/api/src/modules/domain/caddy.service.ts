// TODO: MOVE TO WORKER

import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { normalizeDomain } from "./domain.validation.js";

const execFileAsync = promisify(execFile);

async function runCaddyCommand(args: string[]): Promise<void> {
  try {
    const { stdout, stderr } = await execFileAsync(
      "docker",
      ["exec", env.caddyContainerName, "caddy", ...args],
      {
        timeout: 30000
      }
    );

    if (stdout.trim()) {
      logger.info("caddy command output", { stdout: stdout.trim() });
    }

    if (stderr.trim()) {
      logger.info("caddy command stderr", { stderr: stderr.trim() });
    }
  } catch (error) {
    logger.error("caddy command failed", {
      args,
      error
    });

    throw error instanceof Error
      ? new Error(error.message)
      : new Error("Unknown Caddy command failure");
  }
}

function domainConfigFilename(domain: string): string {
  return `${normalizeDomain(domain)}.caddy`;
}

export const caddyService = {
  async generateDomainConfig(domain: string): Promise<string> {
    const normalized = normalizeDomain(domain);
    await fs.mkdir(env.caddySitesDir, { recursive: true });

    const filePath = path.join(env.caddySitesDir, domainConfigFilename(normalized));
    const resolvedSitesDir = path.resolve(env.caddySitesDir);
    const resolvedFilePath = path.resolve(filePath);

    if (!resolvedFilePath.startsWith(`${resolvedSitesDir}${path.sep}`)) {
      throw new Error("Resolved Caddy config path escaped sites directory");
    }

    const configBody = `${normalized} {\n\trespond "SSL Active"\n}\n`;
    await fs.writeFile(resolvedFilePath, configBody, { mode: 0o600 });

    logger.info("generated caddy domain config", {
      domain: normalized,
      filePath: resolvedFilePath
    });

    return resolvedFilePath;
  },

  async validateConfig(): Promise<void> {
    await runCaddyCommand(["validate", "--config", env.caddyConfigPath]);
    logger.info("caddy config validated");
  },

  async reload(): Promise<void> {
    await runCaddyCommand(["reload", "--config", env.caddyConfigPath]);
    logger.info("caddy config reloaded");
  },

  async applyDomain(domain: string): Promise<void> {
    await this.generateDomainConfig(domain);
    await this.validateConfig();
    await this.reload();
  }
};
