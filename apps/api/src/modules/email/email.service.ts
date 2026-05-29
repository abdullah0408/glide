import { emailRepository } from "./email.repository.js";
import { emailDispatcher } from "./email.dispatcher.js";
import { sendThroughProvider } from "./transports/index.js";
import type {
  EmailSettingsRecord,
  EmailSettingsResponse,
  ProviderConfigMap,
  UpdateEmailSettingsInput,
} from "./email.types.js";

function toResponse(record: EmailSettingsRecord): EmailSettingsResponse {
  const smtp = record.config.smtp;
  return {
    enabled: record.enabled,
    provider: record.provider,
    fromAddress: record.fromAddress,
    fromName: record.fromName,
    smtp: {
      host: smtp?.host ?? "",
      port: smtp?.port ?? 587,
      secure: smtp?.secure ?? false,
      username: smtp?.username ?? "",
      passwordSet: Boolean(smtp?.password),
    },
    resend: {
      apiKeySet: Boolean(record.config.resend?.apiKey),
    },
    sendgrid: {
      apiKeySet: Boolean(record.config.sendgrid?.apiKey),
    },
    updatedAt: record.updatedAt.toISOString(),
  };
}

function mergeConfig(
  existing: Partial<ProviderConfigMap>,
  input: UpdateEmailSettingsInput,
): Partial<ProviderConfigMap> {
  const next: Partial<ProviderConfigMap> = { ...existing };

  if (input.smtp !== undefined) {
    next.smtp = {
      host: input.smtp.host ?? existing.smtp?.host ?? "",
      port: input.smtp.port ?? existing.smtp?.port ?? 587,
      secure: input.smtp.secure ?? existing.smtp?.secure ?? false,
      username: input.smtp.username ?? existing.smtp?.username ?? "",
      password: input.smtp.password ?? existing.smtp?.password ?? "",
    };
  }

  if (input.resend !== undefined) {
    next.resend = {
      apiKey: input.resend.apiKey ?? existing.resend?.apiKey ?? "",
    };
  }

  if (input.sendgrid !== undefined) {
    next.sendgrid = {
      apiKey: input.sendgrid.apiKey ?? existing.sendgrid?.apiKey ?? "",
    };
  }

  return next;
}

export const emailService = {
  async getSettings(): Promise<EmailSettingsResponse> {
    return toResponse(await emailRepository.get());
  },

  async updateSettings(
    input: UpdateEmailSettingsInput,
  ): Promise<EmailSettingsResponse> {
    const existing = await emailRepository.get();
    const merged = mergeConfig(existing.config, input);

    const saved = await emailRepository.upsert({
      enabled: input.enabled,
      provider: input.provider,
      fromAddress: input.fromAddress,
      fromName: input.fromName,
      config: merged,
    });

    emailDispatcher.invalidateRecipientsCache();

    return toResponse(saved);
  },

  async sendTest(to: string): Promise<void> {
    const settings = await emailRepository.get();

    if (!settings.enabled || !settings.provider || !settings.fromAddress) {
      throw Object.assign(
        new Error("Configure and enable an email provider before sending a test"),
        { statusCode: 400 },
      );
    }

    await sendThroughProvider(settings, {
      to: [to],
      subject: "Glide test email",
      text: "This is a test email from Glide. If you received it, your email provider is configured correctly.",
      html: "<p>This is a test email from Glide.</p><p>If you received it, your email provider is configured correctly.</p>",
    });
  },
};
