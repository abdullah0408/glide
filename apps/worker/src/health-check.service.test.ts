import { describe, expect, it } from "vitest";
import { createHealthCheckPlan } from "./health-check.service.js";

describe("createHealthCheckPlan", () => {
  it("checks configured health paths over HTTP from the worker host", () => {
    expect(
      createHealthCheckPlan({
        host: "10.0.0.5",
        port: 3000,
        path: "health",
      }),
    ).toEqual({
      kind: "http",
      url: "http://10.0.0.5:3000/health",
    });
  });

  it("falls back to TCP reachability when no health path is configured", () => {
    expect(
      createHealthCheckPlan({
        host: "10.0.0.5",
        port: 3000,
        path: null,
      }),
    ).toEqual({
      kind: "tcp",
      host: "10.0.0.5",
      port: 3000,
    });
  });
});
