import type {
  ServerNode,
  ServerNodeCapability,
  ServerNodeStatus,
} from "@glide/shared";

export type ServerNodeRecord = Omit<
  ServerNode,
  | "capabilities"
  | "createdAt"
  | "updatedAt"
  | "lastHeartbeatAt"
  | "workerSigningSecretSet"
  | "workerApiTokenSet"
> & {
  capabilities: ServerNodeCapability[];
  workerSigningSecret: string;
  workerApiToken: string;
  lastHeartbeatAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ServerRegistrationTokenRecord = {
  id: string;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
};

export type CreateServerNodeInput = {
  id?: string;
  name: string;
  workerUrl: string;
  routingHost: string;
  status?: ServerNodeStatus;
  capabilities: ServerNodeCapability[];
  workerSigningSecret: string;
  workerApiToken: string;
  allowInsecureWorkerHttp: boolean;
  version?: string | null;
};

export type UpdateServerNodeInput = Partial<{
  name: string;
  workerUrl: string;
  routingHost: string;
  capabilities: ServerNodeCapability[];
  allowInsecureWorkerHttp: boolean;
  version: string | null;
}>;

export type RegisterServerNodeInput = {
  token: string;
  name: string;
  workerUrl: string;
  routingHost: string;
  capabilities: ServerNodeCapability[];
  allowInsecureWorkerHttp: boolean;
  version?: string | null;
};
