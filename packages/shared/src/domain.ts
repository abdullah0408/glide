export const DOMAIN_STATUSES = [
  "pending",
  "validating_dns",
  "generating_ssl",
  "active",
  "failed",
  "domain_not_found",
] as const;

export type DomainStatus = (typeof DOMAIN_STATUSES)[number];

export const SSL_STATUSES = [
  "pending",
  "requesting",
  "active",
  "failed",
] as const;

export type SslStatus = (typeof SSL_STATUSES)[number];

export type Domain = {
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

export type DomainStatusResponse = Domain;

export type DomainDnsRecord = {
  type: "A";
  name: string;
  value: string;
};

export type DomainDnsInstructions = {
  domain: string;
  expectedIp: string;
  records: DomainDnsRecord[];
  verified: boolean;
};
