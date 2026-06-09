import { beforeEach, describe, expect, it, vi } from "vitest";
import { emailDispatcher } from "./email.dispatcher.js";
import { emailRepository } from "./email.repository.js";
import { emailService } from "./email.service.js";
import { sendThroughProvider } from "./transports/index.js";
import type { EmailSettingsRecord } from "./email.types.js";

vi.mock("./email.repository.js");
vi.mock("./email.dispatcher.js");
vi.mock("./transports/index.js");

const mockSettings: EmailSettingsRecord = {
  enabled: false,
  provider: null,
  fromAddress: null,
  fromName: null,
  config: {},
  updatedAt: new Date(),
};

describe("Email Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getSettings", () => {
    it("should return formatted settings", async () => {
      vi.mocked(emailRepository.get).mockResolvedValue(mockSettings);
      const result = await emailService.getSettings();
      expect(result.enabled).toBe(false);
      expect(result.smtp.passwordSet).toBe(false);
    });

    it("should mask passwords and map apikeys", async () => {
      vi.mocked(emailRepository.get).mockResolvedValue({
        ...mockSettings,
        config: {
          smtp: { host: "smtp", port: 587, secure: true, username: "user", password: "pw" },
          resend: { apiKey: "key" },
        },
      });
      const result = await emailService.getSettings();
      expect((result.smtp as any).password).toBeUndefined();
      expect(result.smtp.passwordSet).toBe(true);
      expect(result.resend.apiKeySet).toBe(true);
      expect(result.sendgrid.apiKeySet).toBe(false);
    });
  });

  describe("updateSettings", () => {
    it("should merge config and invalidate cache", async () => {
      vi.mocked(emailRepository.get).mockResolvedValue(mockSettings);
      vi.mocked(emailRepository.upsert).mockResolvedValue({
        ...mockSettings,
        enabled: true,
        provider: "smtp",
        fromAddress: "test@test.com",
      });

      const result = await emailService.updateSettings({
        enabled: true,
        provider: "smtp",
        fromAddress: "test@test.com",
        fromName: "Test",
        smtp: { host: "new.smtp" },
      });

      expect(emailRepository.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          enabled: true,
          provider: "smtp",
          config: expect.objectContaining({
            smtp: expect.objectContaining({ host: "new.smtp" }),
          }),
        }),
      );
      expect(emailDispatcher.invalidateRecipientsCache).toHaveBeenCalled();
      expect(result.enabled).toBe(true);
    });

    it("should merge sendgrid config", async () => {
      vi.mocked(emailRepository.get).mockResolvedValue(mockSettings);
      vi.mocked(emailRepository.upsert).mockResolvedValue(mockSettings);

      await emailService.updateSettings({
        enabled: false,
        provider: null,
        fromAddress: null,
        fromName: null,
        sendgrid: { apiKey: "sg-key" },
      });

      expect(emailRepository.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({
            sendgrid: { apiKey: "sg-key" },
          }),
        }),
      );
    });
  });

  describe("sendTest", () => {
    it("should throw if not configured properly", async () => {
      vi.mocked(emailRepository.get).mockResolvedValue(mockSettings);

      await expect(emailService.sendTest("test@example.com")).rejects.toThrow(
        "Configure and enable",
      );
    });

    it("should send through provider if configured", async () => {
      const activeSettings: EmailSettingsRecord = {
        ...mockSettings,
        enabled: true,
        provider: "smtp",
        fromAddress: "from@example.com",
      };
      vi.mocked(emailRepository.get).mockResolvedValue(activeSettings);

      await emailService.sendTest("test@example.com");
      expect(sendThroughProvider).toHaveBeenCalledWith(
        activeSettings,
        expect.objectContaining({ to: ["test@example.com"] }),
      );
    });
  });
});
