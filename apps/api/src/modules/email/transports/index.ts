import type {
  EmailSettingsRecord,
  SendEmailInput,
} from "../email.types.js";
import { resendTransport } from "./resend.transport.js";
import { sendgridTransport } from "./sendgrid.transport.js";
import { smtpTransport } from "./smtp.transport.js";

export async function sendThroughProvider(
  settings: EmailSettingsRecord,
  input: SendEmailInput,
): Promise<void> {
  if (!settings.provider) {
    throw new Error("Email provider is not configured");
  }

  switch (settings.provider) {
    case "smtp":
      return smtpTransport.send(settings, input);
    case "resend":
      return resendTransport.send(settings, input);
    case "sendgrid":
      return sendgridTransport.send(settings, input);
  }
}
