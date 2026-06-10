import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../worker/worker-client.js", () => ({
  workerClient: {
    sendGetPublicIpRequest: vi.fn().mockResolvedValue({ ip: "1.2.3.4" }),
  },
}));

vi.mock("../../config/env.js", () => ({
  env: {
    workerId: "w1",
    workerUrl: "http://worker:3000",
    caddyUpstreamHost: "127.0.0.1",
    workerSigningSecret: "secret",
    workerApiToken: "token",
  },
}));

import { publicIpService } from "./public-ip.service.js";
import { workerClient } from "../worker/worker-client.js";

const client = vi.mocked(workerClient);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getServerPublicIp", () => {
  it("returns the IP from the worker", async () => {
    const result = await publicIpService.getServerPublicIp();

    expect(result).toBe("1.2.3.4");
    expect(client.sendGetPublicIpRequest).toHaveBeenCalledWith(
      expect.objectContaining({ id: "w1" }),
    );
  });
});
