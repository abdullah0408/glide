import { describe, expect, it } from "vitest";
import {
  validateRegisterServerNode,
  validateUpdateServerNode,
} from "./server-node.validation.js";

describe("server node capability validation", () => {
  it("accepts swarm, registry, and backup worker capabilities", () => {
    const result = validateRegisterServerNode({
      token: "token_123",
      name: "Worker",
      workerUrl: "http://worker:3002",
      routingHost: "worker.local",
      capabilities: ["build", "deploy", "swarm", "caddy", "registry", "backup"],
    });

    expect(result).toEqual({
      success: true,
      data: expect.objectContaining({
        capabilities: ["build", "deploy", "swarm", "caddy", "registry", "backup"],
      }),
    });
  });

  it("rejects unsupported worker capabilities", () => {
    expect(
      validateUpdateServerNode({
        capabilities: ["build", "kubernetes"],
      }),
    ).toEqual({
      success: false,
      error: "capabilities contains an unsupported value",
    });
  });
});
