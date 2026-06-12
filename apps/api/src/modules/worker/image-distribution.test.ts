import { describe, expect, it } from "vitest";
import { chooseImageDistribution, imageRetentionLimit } from "./image-distribution.js";

describe("chooseImageDistribution", () => {
  it("returns registry mode when registryHost is present", () => {
    const result = chooseImageDistribution({
      buildServerId: "s1",
      deployServerId: "s2",
      registryHost: "registry.example.com",
      imageTag: "tag",
    });

    expect(result.mode).toBe("registry");
  });

  it("returns local mode when build and deploy are on the same server", () => {
    const result = chooseImageDistribution({
      buildServerId: "s1",
      deployServerId: "s1",
      registryHost: "",
      imageTag: "tag",
    });

    expect(result.mode).toBe("local");
  });

  it("returns transfer mode when different servers without registry", () => {
    const result = chooseImageDistribution({
      buildServerId: "s1",
      deployServerId: "s2",
      registryHost: "",
      imageTag: "tag",
    });

    expect(result.mode).toBe("transfer");
  });
});

describe("imageRetentionLimit", () => {
  it("returns 5 for null input", () => {
    expect(imageRetentionLimit(null)).toBe(5);
  });

  it("returns 5 for undefined input", () => {
    expect(imageRetentionLimit(undefined)).toBe(5);
  });

  it("returns 5 for non-integer input", () => {
    expect(imageRetentionLimit("abc" as any)).toBe(5);
  });

  it("clamps values less than 1 to 1", () => {
    expect(imageRetentionLimit(0)).toBe(1);
    expect(imageRetentionLimit(-5)).toBe(1);
  });

  it("returns the value for valid positive integers", () => {
    expect(imageRetentionLimit(10)).toBe(10);
  });
});
