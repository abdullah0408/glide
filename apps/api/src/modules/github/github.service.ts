import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { githubRepository } from "./github.repository.js";
import type {
  GithubCloneCredential,
  GithubRepo,
  GithubSettingsRecord,
  GithubSettingsResponse,
  SaveConnectorConnectionInput,
  UpdateGithubSettingsInput,
} from "./github.types.js";

const GITHUB_API_URL = "https://api.github.com";
const STATE_TTL_MS = 10 * 60 * 1000;

type GitHubRepositoryResponse = {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  clone_url: string;
  html_url: string;
  updated_at: string;
  owner: {
    login: string;
  };
};

type GitHubUserResponse = {
  login: string;
};

type ConnectorTokenResponse = {
  token: string;
  expiresAt: string;
  cloneUrl: string;
};

function maskResponse(settings: GithubSettingsRecord): GithubSettingsResponse {
  return {
    mode: settings.mode,
    manualTokenSet: Boolean(settings.manualToken),
    connectorUrl: settings.connectorUrl ?? null,
    connectorConnectionId: settings.connectorConnectionId ?? null,
    connectorConnectionSecretSet: Boolean(settings.connectorConnectionSecret),
    connectorConnected: Boolean(
      settings.connectorConnectionId && settings.connectorConnectionSecret,
    ),
    githubAccount: settings.githubAccount ?? null,
    installationId: settings.installationId ?? null,
    updatedAt: settings.updatedAt,
  };
}

function normalizeGitHubRepo(row: GitHubRepositoryResponse): GithubRepo {
  return {
    id: row.id,
    owner: row.owner.login,
    name: row.name,
    fullName: row.full_name,
    private: row.private,
    defaultBranch: row.default_branch,
    cloneUrl: row.clone_url,
    htmlUrl: row.html_url,
    updatedAt: row.updated_at,
  };
}

function isLocalHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname.endsWith(".localhost")
  );
}

function validateConnectorUrl(value: string): string {
  if (!value.trim()) {
    throw new Error("connectorUrl is required");
  }

  const parsed = new URL(value);

  if (parsed.protocol === "https:") {
    return parsed.origin;
  }

  if (parsed.protocol === "http:" && isLocalHostname(parsed.hostname)) {
    return parsed.origin;
  }

  throw new Error("connectorUrl must use HTTPS outside localhost");
}

function stateSecret(): string {
  const secret =
    env.githubConnectorStateSecret ||
    env.workerSigningSecret ||
    env.workerApiToken;

  if (!secret) {
    throw new Error("GITHUB_CONNECTOR_STATE_SECRET is required");
  }

  return secret;
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function sign(payload: string): string {
  return createHmac("sha256", stateSecret()).update(payload).digest("base64url");
}

function createSignedState(input: {
  instanceUrl: string;
  returnUrl: string;
}): string {
  const payload = encode({
    ...input,
    nonce: randomBytes(16).toString("base64url"),
    expiresAt: Date.now() + STATE_TTL_MS,
  });

  return `${payload}.${sign(payload)}`;
}

function verifySignedState(value: string): {
  instanceUrl: string;
  returnUrl: string;
} {
  const [payload, signature] = value.split(".");

  if (!payload || !signature) {
    throw new Error("Invalid GitHub connector state");
  }

  const expected = sign(payload);
  const actualBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);

  if (
    actualBytes.length !== expectedBytes.length ||
    !timingSafeEqual(actualBytes, expectedBytes)
  ) {
    throw new Error("Invalid GitHub connector state");
  }

  const parsed = JSON.parse(
    Buffer.from(payload, "base64url").toString("utf8"),
  ) as {
    instanceUrl?: unknown;
    returnUrl?: unknown;
    expiresAt?: unknown;
  };

  if (
    typeof parsed.instanceUrl !== "string" ||
    typeof parsed.returnUrl !== "string" ||
    typeof parsed.expiresAt !== "number" ||
    parsed.expiresAt < Date.now()
  ) {
    throw new Error("Expired GitHub connector state");
  }

  return {
    instanceUrl: parsed.instanceUrl,
    returnUrl: parsed.returnUrl,
  };
}

function parseGitHubRepositoryUrl(repositoryUrl: string): {
  owner: string;
  repo: string;
} | null {
  if (repositoryUrl.startsWith("git@github.com:")) {
    const path = repositoryUrl
      .replace("git@github.com:", "")
      .replace(/\.git$/, "");
    const [owner, repo] = path.split("/");
    return owner && repo ? { owner, repo } : null;
  }

  try {
    const url = new URL(repositoryUrl);
    const [owner, repoWithGit] = url.pathname.replace(/^\/+/, "").split("/");
    const repo = repoWithGit?.replace(/\.git$/, "");

    if (url.hostname !== "github.com" || !owner || !repo) {
      return null;
    }

    return { owner, repo };
  } catch {
    return null;
  }
}

function authHeaders(token: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "glide-self-hosted",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

async function githubRequest<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`${GITHUB_API_URL}${path}`, {
    headers: authHeaders(token),
    signal: AbortSignal.timeout(env.githubApiTimeoutMs),
  });

  if (!response.ok) {
    throw new Error(`GitHub API request failed with status ${response.status}`);
  }

  return (await response.json()) as T;
}

async function listReposWithToken(token: string): Promise<GithubRepo[]> {
  const repos: GitHubRepositoryResponse[] = [];

  for (let page = 1; page <= 10; page += 1) {
    const pageRows = await githubRequest<GitHubRepositoryResponse[]>(
      `/user/repos?per_page=100&page=${page}&affiliation=owner,collaborator,organization_member&sort=updated`,
      token,
    );

    repos.push(...pageRows);

    if (pageRows.length < 100) {
      break;
    }
  }

  return repos.map(normalizeGitHubRepo);
}

async function connectorRequest<T>(
  settings: GithubSettingsRecord,
  path: string,
  body: Record<string, unknown> = {},
): Promise<T> {
  if (
    !settings.connectorUrl ||
    !settings.connectorConnectionId ||
    !settings.connectorConnectionSecret
  ) {
    throw new Error("GitHub connector is not connected");
  }

  const base = validateConnectorUrl(settings.connectorUrl);
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Glide-Connection-Id": settings.connectorConnectionId,
      "X-Glide-Connection-Secret": settings.connectorConnectionSecret,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(env.githubApiTimeoutMs),
  });

  if (!response.ok) {
    const message = await response.text().catch(() => response.statusText);
    throw new Error(
      `GitHub connector request failed with status ${response.status}${
        message ? `: ${message}` : ""
      }`,
    );
  }

  const payload = (await response.json()) as { success: true; data: T };
  return payload.data;
}

function requestOrigin(headers: {
  origin?: string;
  host?: string;
  protocol?: string;
}): string {
  if (headers.origin) {
    return headers.origin.replace(/\/+$/, "");
  }

  const protocol = headers.protocol ?? "http";
  return `${protocol}://${headers.host ?? `localhost:${env.port}`}`;
}

export const githubService = {
  async getSettings(): Promise<GithubSettingsResponse> {
    return maskResponse(await githubRepository.get());
  },

  async updateSettings(
    input: UpdateGithubSettingsInput,
  ): Promise<GithubSettingsResponse> {
    const existing = await githubRepository.get();

    const next: GithubSettingsRecord = {
      ...existing,
      mode: input.mode,
    };

    if (input.manualToken !== undefined) {
      const token = input.manualToken?.trim() ?? "";
      if (token) {
        next.manualToken = token;
      } else {
        delete next.manualToken;
      }
    }

    if (input.connectorUrl !== undefined) {
      const connectorUrl = input.connectorUrl?.trim() ?? "";
      if (connectorUrl) {
        next.connectorUrl = validateConnectorUrl(connectorUrl);
      } else {
        delete next.connectorUrl;
      }
    }

    if (input.mode === "none") {
      delete next.manualToken;
      delete next.connectorConnectionId;
      delete next.connectorConnectionSecret;
      delete next.githubAccount;
      delete next.installationId;
    }

    return maskResponse(await githubRepository.save(next));
  },

  async test(): Promise<{
    ok: true;
    account: string | null;
    repoCount: number;
  }> {
    const settings = await githubRepository.get();
    const repos = await this.listRepositories();
    let account = settings.githubAccount ?? null;

    if (settings.mode === "manual" && settings.manualToken) {
      account = (
        await githubRequest<GitHubUserResponse>("/user", settings.manualToken)
      ).login;
    }

    return {
      ok: true,
      account,
      repoCount: repos.length,
    };
  },

  async listRepositories(): Promise<GithubRepo[]> {
    const settings = await githubRepository.get();

    if (settings.mode === "manual") {
      if (!settings.manualToken) {
        throw new Error("GitHub manual token is not configured");
      }

      return listReposWithToken(settings.manualToken);
    }

    if (settings.mode === "managed") {
      return connectorRequest<GithubRepo[]>(settings, "/api/repos");
    }

    throw new Error("GitHub connection is not configured");
  },

  async getCloneCredentialForRepository(
    repositoryUrl: string,
  ): Promise<GithubCloneCredential | null> {
    const settings = await githubRepository.get();
    const parsed = parseGitHubRepositoryUrl(repositoryUrl);

    if (!parsed || settings.mode === "none") {
      return null;
    }

    if (settings.mode === "manual") {
      return settings.manualToken
        ? {
            token: settings.manualToken,
            expiresAt: null,
            cloneUrl: null,
          }
        : null;
    }

    const token = await connectorRequest<ConnectorTokenResponse>(
      settings,
      "/api/token",
      parsed,
    ).catch((error) => {
      logger.warn("failed to resolve managed GitHub clone credential", {
        repositoryUrl,
        error,
      });
      return null;
    });

    if (!token) {
      return null;
    }

    return {
      token: token.token,
      expiresAt: token.expiresAt,
      cloneUrl: token.cloneUrl,
    };
  },

  async getAuthorizationHeaderForRepository(
    repositoryUrl: string,
  ): Promise<string | null> {
    try {
      const credential =
        await this.getCloneCredentialForRepository(repositoryUrl);
      return credential ? `Bearer ${credential.token}` : null;
    } catch (error) {
      logger.warn("failed to resolve GitHub repository credentials", {
        repositoryUrl,
        error,
      });
      return null;
    }
  },

  async buildConnectUrl(input: {
    origin?: string;
    host?: string;
    protocol?: string;
  }): Promise<{ url: string; state: string }> {
    const settings = await githubRepository.get();
    const connectorUrl = validateConnectorUrl(
      settings.connectorUrl || env.githubConnectorUrl,
    );
    const origin = requestOrigin(input);
    const returnUrl = `${origin}/settings?githubCallback=1`;
    const instanceUrl = origin;
    const state = createSignedState({ instanceUrl, returnUrl });
    const url = new URL("/connect", connectorUrl);

    url.searchParams.set("instanceUrl", instanceUrl);
    url.searchParams.set("returnUrl", returnUrl);
    url.searchParams.set("state", state);

    return { url: url.toString(), state };
  },

  async saveConnectorConnection(
    input: SaveConnectorConnectionInput,
  ): Promise<GithubSettingsResponse> {
    verifySignedState(input.state);

    const existing = await githubRepository.get();
    const next = await githubRepository.save({
      ...existing,
      mode: "managed",
      connectorConnectionId: input.connectionId,
      connectorConnectionSecret: input.connectionSecret,
      installationId: input.installationId,
      ...(input.githubAccount ? { githubAccount: input.githubAccount } : {}),
    });

    return maskResponse(next);
  },

  async disconnectConnector(): Promise<GithubSettingsResponse> {
    const existing = await githubRepository.get();

    if (
      existing.mode === "managed" &&
      existing.connectorConnectionId &&
      existing.connectorConnectionSecret &&
      existing.connectorUrl
    ) {
      await connectorRequest(existing, "/api/disconnect").catch((error) => {
        logger.warn("failed to disconnect GitHub connector", { error });
      });
    }

    const next = { ...existing };
    delete next.connectorConnectionId;
    delete next.connectorConnectionSecret;
    delete next.githubAccount;
    delete next.installationId;

    return maskResponse(await githubRepository.save(next));
  },
};
