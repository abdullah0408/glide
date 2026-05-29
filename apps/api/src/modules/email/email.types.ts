import type { DomainRecord } from "../domain/domain.types.js";
import type {
  DeploymentRecord,
  ProjectRecord,
} from "../project/project.types.js";
import type { User } from "../user/user.types.js";

export const EMAIL_PROVIDERS = ["smtp", "resend", "sendgrid"] as const;

export type EmailProvider = (typeof EMAIL_PROVIDERS)[number];

export type SmtpProviderConfig = {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
};

export type ResendProviderConfig = {
  apiKey: string;
};

export type SendgridProviderConfig = {
  apiKey: string;
};

export type ProviderConfigMap = {
  smtp: SmtpProviderConfig;
  resend: ResendProviderConfig;
  sendgrid: SendgridProviderConfig;
};

export type EmailSettingsRecord = {
  enabled: boolean;
  provider: EmailProvider | null;
  fromAddress: string | null;
  fromName: string | null;
  config: Partial<ProviderConfigMap>;
  updatedAt: Date;
};

export type EmailSettingsResponse = {
  enabled: boolean;
  provider: EmailProvider | null;
  fromAddress: string | null;
  fromName: string | null;
  smtp: Omit<SmtpProviderConfig, "password"> & { passwordSet: boolean };
  resend: { apiKeySet: boolean };
  sendgrid: { apiKeySet: boolean };
  updatedAt: string;
};

export type UpdateEmailSettingsInput = {
  enabled: boolean;
  provider: EmailProvider | null;
  fromAddress: string | null;
  fromName: string | null;
  smtp?: Partial<SmtpProviderConfig>;
  resend?: Partial<ResendProviderConfig>;
  sendgrid?: Partial<SendgridProviderConfig>;
};

export type SendEmailInput = {
  to: string[];
  subject: string;
  text: string;
  html: string;
};

export type EmailEvent =
  | { type: "user.created"; newUser: User; actor: User }
  | { type: "user.updated"; targetUser: User; actor: User }
  | { type: "user.deleted"; targetUser: User; actor: User }
  | { type: "project.created"; project: ProjectRecord; actor: User }
  | { type: "project.updated"; project: ProjectRecord; actor: User }
  | { type: "project.deleted"; project: ProjectRecord; actor: User }
  | {
      type: "deployment.succeeded";
      deployment: DeploymentRecord;
      project: ProjectRecord;
    }
  | {
      type: "deployment.failed";
      deployment: DeploymentRecord;
      project: ProjectRecord;
      error: string;
    }
  | { type: "domain.created"; domain: DomainRecord; actor: User }
  | { type: "domain.activated"; domain: DomainRecord; actor: User | null }
  | {
      type: "domain.failed";
      domain: DomainRecord;
      error: string;
      actor: User | null;
    }
  | { type: "domain.deleted"; domain: DomainRecord; actor: User };

export type EmailEventType = EmailEvent["type"];

export type RenderedEmail = {
  subject: string;
  text: string;
  html: string;
};
