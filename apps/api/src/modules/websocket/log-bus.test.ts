import { describe, expect, it, vi } from "vitest";
import { logBus } from "./log-bus.js";

describe("logBus", () => {
  it("fans out published events to subscribers", () => {
    const handler = vi.fn();
    logBus.subscribe(handler);

    logBus.publish("deploy-1", "log line 1");

    expect(handler).toHaveBeenCalledWith("deploy-1", "log line 1");
  });

  it("stops delivery after unsubscribe", () => {
    const handler = vi.fn();
    const unsubscribe = logBus.subscribe(handler);

    unsubscribe();
    logBus.publish("deploy-1", "log line 2");

    expect(handler).not.toHaveBeenCalled();
  });

  it("supports multiple subscribers", () => {
    const handler1 = vi.fn();
    const handler2 = vi.fn();
    const unsub1 = logBus.subscribe(handler1);
    const unsub2 = logBus.subscribe(handler2);

    logBus.publish("deploy-1", "log line");

    expect(handler1).toHaveBeenCalledWith("deploy-1", "log line");
    expect(handler2).toHaveBeenCalledWith("deploy-1", "log line");

    unsub1();
    unsub2();
  });

  it("does not throw when no subscribers", () => {
    expect(() => logBus.publish("deploy-1", "log")).not.toThrow();
  });
});
