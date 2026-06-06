import { describe, expect, it } from "vitest";
import {
  chooseImageDistribution,
  imageRetentionLimit,
} from "./image-distribution.js";

describe("chooseImageDistribution", () => {
  it("uses local images for single-node deployments without a registry", () => {
    expect(
      chooseImageDistribution({
        registryHost: "",
        buildServerId: "local",
        deployServerId: "local",
      }),
    ).toEqual({
      mode: "local",
      requiresRegistry: false,
      requiresTransfer: false,
    });
  });

  it("uses configured registry for image distribution", () => {
    expect(
      chooseImageDistribution({
        registryHost: "registry.example.com",
        buildServerId: "builder",
        deployServerId: "runner",
      }),
    ).toEqual({
      mode: "registry",
      requiresRegistry: true,
      requiresTransfer: false,
      registryHost: "registry.example.com",
    });
  });

  it("falls back to image transfer for multi-node deployments without a registry", () => {
    expect(
      chooseImageDistribution({
        registryHost: "",
        buildServerId: "builder",
        deployServerId: "runner",
      }),
    ).toEqual({
      mode: "transfer",
      requiresRegistry: false,
      requiresTransfer: true,
    });
  });
});

describe("imageRetentionLimit", () => {
  it("defaults to keeping five images and never returns less than one", () => {
    expect(imageRetentionLimit(undefined)).toBe(5);
    expect(imageRetentionLimit(null)).toBe(5);
    expect(imageRetentionLimit(0)).toBe(1);
    expect(imageRetentionLimit(8)).toBe(8);
  });
});
