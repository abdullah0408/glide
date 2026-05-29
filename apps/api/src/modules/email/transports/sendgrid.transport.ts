import { logger } from "../../../config/logger.js";
import type {
  EmailSettingsRecord,
  SendEmailInput,
} from "../email.types.js";

const SENDGRID_ENDPOINT = "https://api.sendgrid.com/v3/mail/send";

export const sendgridTransport = {
  async send(
    settings: EmailSettingsRecord,
    input: SendEmailInput,
  ): Promise<void> {
    const apiKey = settings.config.sendgrid?.apiKey;
    const fromAddress = settings.fromAddress;

    if (!apiKey) {
      throw new Error("SendGrid API key is not configured");
    }

    if (!fromAddress) {
      throw new Error("fromAddress is required for SendGrid");
    }

    const payload = {
      personalizations: [
        {
          to: input.to.map((email) => ({ email })),
          subject: input.subject,
        },
      ],
      from: settings.fromName
        ? { email: fromAddress, name: settings.fromName }
        : { email: fromAddress },
      content: [
        { type: "text/plain", value: input.text },
        { type: "text/html", value: input.html },
      ],
    };

    const response = await fetch(SENDGRID_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const message = await response.text().catch(() => response.statusText);
      throw new Error(`SendGrid send failed: ${response.status} ${message}`);
    }

    logger.debug("sendgrid email sent", {
      to: input.to,
      subject: input.subject,
    });
  },
};
