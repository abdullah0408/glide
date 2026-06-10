import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./smtp.transport.js", () => ({
  smtpTransport: {
    send: vi.fn(),
  },
}));

vi.mock("./resend.transport.js", () => ({
  resendTransport: {
    send: vi.fn(),
  },
}));

vi.mock("./sendgrid.transport.js", () => ({
  sendgridTransport: {
    send: vi.fn(),
  },
}));

import { sendThroughProvider } from "./index.js";
import { smtpTransport } from "./smtp.transport.js";
import { resendTransport } from "./resend.transport.js";
import { sendgridTransport } from "./sendgrid.transport.js";
import type { EmailSettingsRecord, SendEmailInput } from "../email.types.js";

const mockSmtp = vi.mocked(smtpTransport);
const mockResend = vi.mocked(resendTransport);
const mockSendgrid = vi.mocked(sendgridTransport);

const input: SendEmailInput = {
  to: ["test@example.com"],
  subject: "Test",
  text: "Hello",
  html: "<p>Hello</p>",
};

function makeSettings(
  overrides: Partial<EmailSettingsRecord> = {},
): EmailSettingsRecord {
  return {
    enabled: true,
    provider: "smtp",
    fromAddress: "noreply@example.com",
    fromName: "Glide",
    config: {},
    updatedAt: new Date(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sendThroughProvider", () => {
  it("throws when provider is not configured", async () => {
    await expect(
      sendThroughProvider(makeSettings({ provider: null }), input),
    ).rejects.toThrow("Email provider is not configured");
  });

  it("routes to smtp transport", async () => {
    await sendThroughProvider(makeSettings({ provider: "smtp" }), input);

    expect(mockSmtp.send).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "smtp" }),
      input,
    );
  });

  it("routes to resend transport", async () => {
    await sendThroughProvider(makeSettings({ provider: "resend" }), input);

    expect(mockResend.send).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "resend" }),
      input,
    );
  });

  it("routes to sendgrid transport", async () => {
    await sendThroughProvider(makeSettings({ provider: "sendgrid" }), input);

    expect(mockSendgrid.send).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "sendgrid" }),
      input,
    );
  });
});
