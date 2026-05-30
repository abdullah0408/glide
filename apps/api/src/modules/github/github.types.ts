export type GithubConnectionMode = "none" | "manual" | "managed";

export type GithubSettingsRecord = {
  mode: GithubConnectionMode;
  manualToken?: string;
  connectorUrl?: string;
  connectorConnectionId?: string;
  connectorConnectionSecret?: string;
  githubAccount?: string;
  installationId?: string;
  updatedAt: string;
};

export type GithubSettingsResponse = {
  mode: GithubConnectionMode;
  manualTokenSet: boolean;
  connectorUrl: string | null;
  connectorConnectionId: string | null;
  connectorConnectionSecretSet: boolean;
  connectorConnected: boolean;
  githubAccount: string | null;
  installationId: string | null;
  updatedAt: string;
};

export type GithubRepo = {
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

export type UpdateGithubSettingsInput = {
  mode: GithubConnectionMode;
  manualToken?: string | null;
  connectorUrl?: string | null;
};

export type SaveConnectorConnectionInput = {
  state: string;
  connectionId: string;
  connectionSecret: string;
  installationId: string;
  githubAccount?: string | null;
};

export type GithubCloneCredential = {
  token: string;
  expiresAt: string | null;
  cloneUrl: string | null;
};
