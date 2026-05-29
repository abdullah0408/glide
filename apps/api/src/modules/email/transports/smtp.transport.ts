import nodemailer from "nodemailer";
import { logger } from "../../../config/logger.js";
import type {
  EmailSettingsRecord,
  SendEmailInput,
  SmtpProviderConfig,
} from "../email.types.js";

function buildFrom(settings: EmailSettingsRecord): string {
  const address = settings.fromAddress ?? "";

  if (settings.fromName) {
    return `${settings.fromName} <${address}>`;
  }

  return address;
}

function isCompleteSmtp(
  config: Partial<SmtpProviderConfig> | undefined,
): config is SmtpProviderConfig {
  return Boolean(
    config &&
      config.host &&
      config.port &&
      typeof config.secure === "boolean" &&
      config.username &&
      config.password,
  );
}

export const smtpTransport = {
  async send(
    settings: EmailSettingsRecord,
    input: SendEmailInput,
  ): Promise<void> {
    const config = settings.config.smtp;

    if (!isCompleteSmtp(config)) {
      throw new Error("SMTP provider is missing host, port, or credentials");
    }

    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.username,
        pass: config.password,
      },
    });

    try {
      await transporter.sendMail({
        from: buildFrom(settings),
        to: input.to.join(", "),
        subject: input.subject,
        text: input.text,
        html: input.html,
      });
    } finally {
      transporter.close();
    }

    logger.debug("smtp email sent", {
      to: input.to,
      subject: input.subject,
    });
  },
};
