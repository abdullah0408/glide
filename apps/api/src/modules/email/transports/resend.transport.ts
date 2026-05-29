import { logger } from "../../../config/logger.js";
import type {
  EmailSettingsRecord,
  SendEmailInput,
} from "../email.types.js";

const RESEND_ENDPOINT = "https://api.resend.com/emails";

function buildFrom(settings: EmailSettingsRecord): string {
  const address = settings.fromAddress ?? "";

  if (settings.fromName) {
    return `${settings.fromName} <${address}>`;
  }

  return address;
}

export const resendTransport = {
  async send(
    settings: EmailSettingsRecord,
    input: SendEmailInput,
  ): Promise<void> {
    const apiKey = settings.config.resend?.apiKey;

    if (!apiKey) {
      throw new Error("Resend API key is not configured");
    }

    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: buildFrom(settings),
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      }),
    });

    if (!response.ok) {
      const message = await response.text().catch(() => response.statusText);
      throw new Error(`Resend send failed: ${response.status} ${message}`);
    }

    logger.debug("resend email sent", {
      to: input.to,
      subject: input.subject,
    });
  },
};
