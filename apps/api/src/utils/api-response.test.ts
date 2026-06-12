import { describe, expect, it, vi } from "vitest";
import { sendSuccess } from "./api-response.js";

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
  return res as any;
}

describe("sendSuccess", () => {
  it("sends a success response with default 200 status", () => {
    const res = fakeRes();

    sendSuccess(res, { id: "1" });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { id: "1" },
    });
  });

  it("sends a success response with custom status code", () => {
    const res = fakeRes();

    sendSuccess(res, { id: "1" }, 201);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { id: "1" },
    });
  });

  it("handles array data", () => {
    const res = fakeRes();

    sendSuccess(res, [1, 2, 3]);

    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: [1, 2, 3],
    });
  });

  it("handles null data", () => {
    const res = fakeRes();

    sendSuccess(res, null);

    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: null,
    });
  });
});
