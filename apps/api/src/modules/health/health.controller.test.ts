import { describe, expect, it, vi } from "vitest";
import { healthController } from "./health.controller.js";
import { sendSuccess } from "../../utils/api-response.js";

vi.mock("../../utils/api-response.js", () => ({
  sendSuccess: vi.fn(),
}));

describe("Health Controller", () => {
  it("should return ok", () => {
    const mockRequest = {} as any;
    const mockResponse = {} as any;

    healthController.check(mockRequest, mockResponse, vi.fn());

    expect(sendSuccess).toHaveBeenCalledWith(mockResponse, {
      service: "api",
      status: "ok",
    });
  });
});
