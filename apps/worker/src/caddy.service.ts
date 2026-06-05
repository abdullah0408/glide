import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { domainToASCII } from "node:url";
import { promisify } from "node:util";
import { env } from "./config.js";
import { logger } from "./logger.js";

const execFileAsync = promisify(execFile);

function normalizeDomain(input: string): string {
  const trimmed = input.trim().toLowerCase();
  const withoutTrailingDot = trimmed.endsWith(".")
    ? trimmed.slice(0, -1)
    : trimmed;
  const ascii = domainToASCII(withoutTrailingDot);

  if (!ascii) {
    throw new Error("domain must be a valid hostname");
  }

  return ascii;
}

async function runCaddyCommand(args: string[]): Promise<void> {
  try {
    const { stdout, stderr } = await execFileAsync(
      "docker",
      ["exec", env.caddyContainerName, "caddy", ...args],
      {
        timeout: 30000,
      },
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
      error,
    });

    throw error instanceof Error
      ? new Error(error.message)
      : new Error("Unknown Caddy command failure");
  }
}

function domainConfigFilename(domain: string): string {
  return `${normalizeDomain(domain)}.caddy`;
}

function resolveDomainConfigPath(domain: string): string {
  const filePath = path.join(env.caddySitesDir, domainConfigFilename(domain));
  const resolvedSitesDir = path.resolve(env.caddySitesDir);
  const resolvedFilePath = path.resolve(filePath);
  const relativePath = path.relative(resolvedSitesDir, resolvedFilePath);

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error("Resolved Caddy config path escaped sites directory");
  }

  return resolvedFilePath;
}

function safeLogFilename(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.-]+/g, "-");
}

function accessLogPath(projectId: string): string {
  return path.join(env.caddyAccessLogsDir, `${safeLogFilename(projectId)}.jsonl`);
}

export const caddyService = {
  async writeSiteConfig(domain: string, configBody: string): Promise<string> {
    const normalized = normalizeDomain(domain);
    await fs.mkdir(env.caddySitesDir, { recursive: true });

    const resolvedFilePath = resolveDomainConfigPath(normalized);

    await fs.writeFile(resolvedFilePath, configBody, { mode: 0o600 });

    logger.info("generated caddy domain config", {
      domain: normalized,
      filePath: resolvedFilePath,
    });

    return resolvedFilePath;
  },

  generateDomainConfig(domain: string): Promise<string> {
    const normalized = normalizeDomain(domain);
    return this.writeSiteConfig(
      normalized,
      `${normalized} {\n\trespond "SSL Active"\n}\n`,
    );
  },

  generateReverseProxyConfig(
    domain: string,
    upstream: string,
    projectId?: string,
  ): Promise<string> {
    const normalized = normalizeDomain(domain);
    const logBlock = projectId
      ? `\n\tlog {\n\t\toutput file ${accessLogPath(projectId)} {\n\t\t\troll_size 10MiB\n\t\t\troll_keep 5\n\t\t\troll_keep_for 720h\n\t\t}\n\t\tformat json\n\t}\n`
      : "";

    return this.writeSiteConfig(
      normalized,
      `${normalized} {${logBlock}\n\treverse_proxy ${upstream}\n}\n`,
    );
  },

  generateDashboardConfig(
    domain: string,
    wildcardDomains: string[],
    apiUpstream: string,
    dashboardUpstream: string,
  ): Promise<string> {
    const normalized = normalizeDomain(domain);
    const siteAddresses = [normalized, ...wildcardDomains].join(", ");

    return this.writeSiteConfig(
      normalized,
      `${siteAddresses} {\n\thandle /api* {\n\t\treverse_proxy ${apiUpstream}\n\t}\n\n\thandle {\n\t\treverse_proxy ${dashboardUpstream}\n\t}\n}\n`,
    );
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
  },

  async applyReverseProxy(
    domain: string,
    upstream: string,
    projectId?: string,
  ): Promise<void> {
    if (projectId) {
      await fs.mkdir(env.caddyAccessLogsDir, { recursive: true });
    }

    await this.generateReverseProxyConfig(domain, upstream, projectId);
    await this.validateConfig();
    await this.reload();
  },

  async applyDashboardDomain(input: {
    domain: string;
    wildcardDomains: string[];
    apiUpstream: string;
    dashboardUpstream: string;
  }): Promise<void> {
    await this.generateDashboardConfig(
      input.domain,
      input.wildcardDomains,
      input.apiUpstream,
      input.dashboardUpstream,
    );
    await this.validateConfig();
    await this.reload();
  },

  async removeDomain(domain: string): Promise<boolean> {
    const normalized = normalizeDomain(domain);
    const resolvedFilePath = resolveDomainConfigPath(normalized);

    try {
      await fs.rm(resolvedFilePath);
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return false;
      }

      throw error;
    }

    logger.info("removed caddy domain config", {
      domain: normalized,
      filePath: resolvedFilePath,
    });

    await this.validateConfig();
    await this.reload();

    return true;
  },
};
