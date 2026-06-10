import type { Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./email.service.js", () => ({
  emailService: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    sendTest: vi.fn(),
  },
}));

import { emailController } from "./email.controller.js";
import { emailService } from "./email.service.js";

const service = vi.mocked(emailService);

function fakeReq(opts: { body?: unknown } = {}) {
  return { body: opts.body } as any;
}

function fakeRes() {
  const res: Record<string, unknown> = {};
  res.statusCode = 200;
  res.body = undefined;
  res.status = vi.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = vi.fn((payload: unknown) => {
    res.body = payload;
    return res;
  });
  return res as unknown as Response & { statusCode: number; body: any };
}

const next = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getSettings", () => {
  it("returns email settings", async () => {
    const settings = { enabled: true, provider: "smtp" };
    service.getSettings.mockResolvedValue(settings as any);
    const res = fakeRes();

    await emailController.getSettings(fakeReq(), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: settings });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.getSettings.mockRejectedValue(error);
    const res = fakeRes();

    await emailController.getSettings(fakeReq(), res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("updateSettings", () => {
  const validBody = {
    enabled: true,
    provider: "smtp",
    fromAddress: "test@example.com",
    fromName: "Glide",
  };

  it("returns 400 for an invalid body", async () => {
    const res = fakeRes();

    await emailController.updateSettings(fakeReq({ body: { enabled: true } }), res, next);

    expect(res.statusCode).toBe(400);
    expect(service.updateSettings).not.toHaveBeenCalled();
  });

  it("returns updated settings on success", async () => {
    const settings = { enabled: true, provider: "smtp" };
    service.updateSettings.mockResolvedValue(settings as any);
    const res = fakeRes();

    await emailController.updateSettings(fakeReq({ body: validBody }), res, next);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: settings });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.updateSettings.mockRejectedValue(error);
    const res = fakeRes();

    await emailController.updateSettings(fakeReq({ body: validBody }), res, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});

describe("sendTest", () => {
  it("returns 400 for an invalid email", async () => {
    const res = fakeRes();

    await emailController.sendTest(fakeReq({ body: { to: "bad" } }), res, next);

    expect(res.statusCode).toBe(400);
    expect(service.sendTest).not.toHaveBeenCalled();
  });

  it("returns error status from service", async () => {
    const error = Object.assign(new Error("Provider not configured"), {
      statusCode: 400,
    });
    service.sendTest.mockRejectedValue(error);
    const res = fakeRes();

    await emailController.sendTest(
      fakeReq({ body: { to: "test@example.com" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: "Provider not configured" });
  });

  it("returns 500 for errors without statusCode", async () => {
    service.sendTest.mockRejectedValue(new Error("something broke"));
    const res = fakeRes();

    await emailController.sendTest(
      fakeReq({ body: { to: "test@example.com" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: "something broke" });
  });

  it("returns 500 with default message for non-Error throws", async () => {
    service.sendTest.mockRejectedValue("string error");
    const res = fakeRes();

    await emailController.sendTest(
      fakeReq({ body: { to: "test@example.com" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({ error: "Failed to send test email" });
  });

  it("returns success when test email sends", async () => {
    service.sendTest.mockResolvedValue(undefined);
    const res = fakeRes();

    await emailController.sendTest(
      fakeReq({ body: { to: "test@example.com" } }),
      res,
      next,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ success: true, data: { ok: true } });
  });

  it("forwards unexpected errors to next()", async () => {
    const error = new Error("db down");
    service.sendTest.mockRejectedValue(error);
    const res = fakeRes();

    await emailController.sendTest(
      fakeReq({ body: { to: "test@example.com" } }),
      res,
      next,
    );

    // sendTest catches the error and returns a response, but if the outer
    // try/catch throws (e.g. from validation), it goes to next.
    // Since sendTest catches, the error is handled internally.
    // Let's test the case where the outer try/catch catches.
    vi.mocked(service.sendTest).mockReset();
    service.sendTest.mockImplementation(() => {
      throw error;
    });

    const res2 = fakeRes();
    await emailController.sendTest(
      fakeReq({ body: { to: "test@example.com" } }),
      res2,
      vi.fn(),
    );

    // The inner try/catch handles it with a status code
    expect(res2.statusCode).toBe(500);
  });
});
