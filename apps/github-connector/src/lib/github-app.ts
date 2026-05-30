import { createSign } from "node:crypto";

const GITHUB_API_URL = "https://api.github.com";

type GitHubAppResponse = {
  slug: string;
};

type GitHubInstallationResponse = {
  account?: {
    login?: string;
  };
};

type GitHubTokenResponse = {
  token: string;
  expires_at: string;
};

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

type InstallationRepositoriesResponse = {
  repositories: GitHubRepositoryResponse[];
};

export type NormalizedRepo = {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  cloneUrl: string;
  htmlUrl: string;
  updatedAt: string;
};

function requiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function privateKey(): string {
  return requiredEnv("GITHUB_APP_PRIVATE_KEY").replace(/\\n/g, "\n");
}

export function createAppJwt(): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({
      iat: now - 60,
      exp: now + 9 * 60,
      iss: requiredEnv("GITHUB_APP_ID"),
    }),
  );
  const body = `${header}.${payload}`;
  const signature = createSign("RSA-SHA256").update(body).sign(privateKey());

  return `${body}.${base64url(signature)}`;
}

async function githubJson<T>(
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${GITHUB_API_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "glide-github-connector",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    throw new Error(`GitHub API failed with status ${response.status}`);
  }

  return (await response.json()) as T;
}

function normalizeRepo(repo: GitHubRepositoryResponse): NormalizedRepo {
  return {
    id: repo.id,
    owner: repo.owner.login,
    name: repo.name,
    fullName: repo.full_name,
    private: repo.private,
    defaultBranch: repo.default_branch,
    cloneUrl: repo.clone_url,
    htmlUrl: repo.html_url,
    updatedAt: repo.updated_at,
  };
}

let appSlugCache: string | null = null;

export const githubApp = {
  async installationUrl(state: string): Promise<string> {
    if (!appSlugCache) {
      const app = await githubJson<GitHubAppResponse>("/app", createAppJwt());
      appSlugCache = app.slug;
    }

    const url = new URL(
      `https://github.com/apps/${appSlugCache}/installations/new`,
    );
    url.searchParams.set("state", state);
    return url.toString();
  },

  async installationAccount(
    installationId: string,
  ): Promise<string | null> {
    const installation = await githubJson<GitHubInstallationResponse>(
      `/app/installations/${encodeURIComponent(installationId)}`,
      createAppJwt(),
    );

    return installation.account?.login ?? null;
  },

  async createInstallationToken(
    installationId: string,
  ): Promise<{ token: string; expiresAt: string }> {
    const response = await githubJson<GitHubTokenResponse>(
      `/app/installations/${encodeURIComponent(
        installationId,
      )}/access_tokens`,
      createAppJwt(),
      { method: "POST" },
    );

    return {
      token: response.token,
      expiresAt: response.expires_at,
    };
  },

  async listRepositories(token: string): Promise<NormalizedRepo[]> {
    const repos: NormalizedRepo[] = [];

    for (let page = 1; page <= 10; page += 1) {
      const response = await githubJson<InstallationRepositoriesResponse>(
        `/installation/repositories?per_page=100&page=${page}`,
        token,
      );
      repos.push(...response.repositories.map(normalizeRepo));

      if (response.repositories.length < 100) {
        break;
      }
    }

    return repos;
  },
};
