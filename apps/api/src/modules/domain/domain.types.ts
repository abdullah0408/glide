import type {
  DomainDnsInstructions,
  DomainStatus,
  SslStatus,
} from "@glide/shared";

export type DomainRecord = {
  id: string;
  domain: string;
  projectId: string | null;
  projectName: string | null;
  status: DomainStatus;
  sslStatus: SslStatus;
  dnsResolved: boolean;
  httpsReachable: boolean;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type DomainResponse = {
  id: string;
  domain: string;
  projectId: string | null;
  projectName: string | null;
  status: DomainStatus;
  sslStatus: SslStatus;
  dnsResolved: boolean;
  httpsReachable: boolean;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateDomainInput = {
  domain: string;
  projectId: string | null;
};

export type UpdateDomainInput = {
  projectId: string | null;
};

export type DomainProvisioningPatch = Partial<
  Pick<
    DomainRecord,
    "status" | "sslStatus" | "dnsResolved" | "httpsReachable" | "lastError"
  >
>;

export type DomainDnsInstructionsResponse = DomainDnsInstructions;
