import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../config/logger.js", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock("../user/user.repository.js", () => ({
  userRepository: {
    findById: vi.fn(),
  },
}));

vi.mock("./email.repository.js", () => ({
  emailRepository: {
    get: vi.fn(),
  },
}));

vi.mock("./email.recipients.js", () => ({
  emailRecipients: {
    getAdmins: vi.fn(),
    invalidate: vi.fn(),
  },
  dedupeEmails: vi.fn((emails: (string | null | undefined)[]) =>
    emails.filter((e): e is string => Boolean(e)),
  ),
}));

vi.mock("./email.renderer.js", () => ({
  renderEmail: vi.fn().mockReturnValue({
    subject: "Test Subject",
    text: "Test body",
    html: "<p>Test</p>",
  }),
}));

vi.mock("./transports/index.js", () => ({
  sendThroughProvider: vi.fn(),
}));

import { emailDispatcher } from "./email.dispatcher.js";
import { emailRepository } from "./email.repository.js";
import { emailRecipients, dedupeEmails } from "./email.recipients.js";
import { sendThroughProvider } from "./transports/index.js";
import type { User } from "../user/user.types.js";
import type { EmailSettingsRecord } from "./email.types.js";

const mockRepo = vi.mocked(emailRepository);
const mockRecipients = vi.mocked(emailRecipients);
const mockSend = vi.mocked(sendThroughProvider);
const mockDedupe = vi.mocked(dedupeEmails);

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "u1",
    name: "Test",
    email: "t@test.com",
    avatar: null,
    role: "admin",
    permissions: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeSettings(overrides: Partial<EmailSettingsRecord> = {}): EmailSettingsRecord {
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

describe("dispatch", () => {
  it("skips when email is not enabled", async () => {
    mockRepo.get.mockResolvedValue(makeSettings({ enabled: false }));

    await emailDispatcher.dispatch({
      type: "user.created",
      newUser: makeUser(),
      actor: makeUser(),
    });

    expect(mockSend).not.toHaveBeenCalled();
  });

  it("skips when provider is not set", async () => {
    mockRepo.get.mockResolvedValue(makeSettings({ provider: null }));

    await emailDispatcher.dispatch({
      type: "user.created",
      newUser: makeUser(),
      actor: makeUser(),
    });

    expect(mockSend).not.toHaveBeenCalled();
  });

  it("skips when fromAddress is not set", async () => {
    mockRepo.get.mockResolvedValue(makeSettings({ fromAddress: null }));

    await emailDispatcher.dispatch({
      type: "user.created",
      newUser: makeUser(),
      actor: makeUser(),
    });

    expect(mockSend).not.toHaveBeenCalled();
  });

  it("skips when no recipients resolved", async () => {
    mockRepo.get.mockResolvedValue(makeSettings());
    mockRecipients.getAdmins.mockResolvedValue([]);
    mockDedupe.mockReturnValue([]);

    await emailDispatcher.dispatch({
      type: "user.created",
      newUser: makeUser(),
      actor: makeUser(),
    });

    expect(mockSend).not.toHaveBeenCalled();
  });

  it("dispatches user.created emails", async () => {
    mockRepo.get.mockResolvedValue(makeSettings());
    mockRecipients.getAdmins.mockResolvedValue([{ email: "admin@test.com", name: "Admin" }]);
    mockDedupe.mockReturnValue(["admin@test.com"]);

    await emailDispatcher.dispatch({
      type: "user.created",
      newUser: makeUser(),
      actor: makeUser(),
    });

    expect(mockSend).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ to: ["admin@test.com"] }),
    );
  });

  it("dispatches user.updated emails", async () => {
    mockRepo.get.mockResolvedValue(makeSettings());
    mockRecipients.getAdmins.mockResolvedValue([]);
    mockDedupe.mockReturnValue(["target@test.com"]);

    await emailDispatcher.dispatch({
      type: "user.updated",
      targetUser: makeUser({ email: "target@test.com" }),
      actor: makeUser(),
    });

    expect(mockSend).toHaveBeenCalled();
  });

  it("dispatches user.deleted emails", async () => {
    mockRepo.get.mockResolvedValue(makeSettings());
    mockRecipients.getAdmins.mockResolvedValue([]);
    mockDedupe.mockReturnValue(["admin@test.com"]);

    await emailDispatcher.dispatch({
      type: "user.deleted",
      targetUser: makeUser(),
      actor: makeUser(),
    });

    expect(mockSend).toHaveBeenCalled();
  });

  it("dispatches project event emails", async () => {
    mockRepo.get.mockResolvedValue(makeSettings());
    mockRecipients.getAdmins.mockResolvedValue([]);
    mockDedupe.mockReturnValue(["actor@test.com"]);

    await emailDispatcher.dispatch({
      type: "project.created",
      project: { id: "p1" } as any,
      actor: makeUser({ email: "actor@test.com" }),
    });

    expect(mockSend).toHaveBeenCalled();
  });

  it("dispatches domain event emails", async () => {
    mockRepo.get.mockResolvedValue(makeSettings());
    mockRecipients.getAdmins.mockResolvedValue([]);
    mockDedupe.mockReturnValue(["actor@test.com"]);

    await emailDispatcher.dispatch({
      type: "domain.created",
      domain: { id: "d1" } as any,
      actor: makeUser({ email: "actor@test.com" }),
    });

    expect(mockSend).toHaveBeenCalled();
  });

  it("dispatches domain.activated emails", async () => {
    mockRepo.get.mockResolvedValue(makeSettings());
    mockRecipients.getAdmins.mockResolvedValue([]);
    mockDedupe.mockReturnValue(["actor@test.com"]);

    await emailDispatcher.dispatch({
      type: "domain.activated",
      domain: { id: "d1" } as any,
      actor: makeUser({ email: "actor@test.com" }),
    });

    expect(mockSend).toHaveBeenCalled();
  });

  it("handles null actor for domain events", async () => {
    mockRepo.get.mockResolvedValue(makeSettings());
    mockRecipients.getAdmins.mockResolvedValue([]);
    mockDedupe.mockReturnValue(["admin@test.com"]);

    await emailDispatcher.dispatch({
      type: "domain.activated",
      domain: { id: "d1" } as any,
      actor: null,
    });

    expect(mockSend).toHaveBeenCalled();
  });

  it("catches and logs errors", async () => {
    mockRepo.get.mockRejectedValue(new Error("db down"));

    await emailDispatcher.dispatch({
      type: "user.created",
      newUser: makeUser(),
      actor: makeUser(),
    });

    // Should not throw
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe("invalidateRecipientsCache", () => {
  it("invalidates the recipients cache", () => {
    emailDispatcher.invalidateRecipientsCache();

    expect(mockRecipients.invalidate).toHaveBeenCalled();
  });
});
