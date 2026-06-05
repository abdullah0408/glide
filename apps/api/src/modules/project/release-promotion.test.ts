import { describe, expect, it } from "vitest";
import {
  decidePromotion,
  evaluateReleaseGroupStatus,
  type ServicePromotionState,
} from "./release-promotion.js";

function service(
  overrides: Partial<ServicePromotionState> = {},
): ServicePromotionState {
  return {
    serviceId: "web",
    status: "healthy",
    requiredForPromotion: true,
    ...overrides,
  };
}

describe("evaluateReleaseGroupStatus", () => {
  it("marks all healthy services as healthy", () => {
    expect(
      evaluateReleaseGroupStatus([
        service({ serviceId: "web" }),
        service({ serviceId: "api", status: "running" }),
      ]),
    ).toBe("healthy");
  });

  it("marks mixed healthy and failed services as partial_failed", () => {
    expect(
      evaluateReleaseGroupStatus([
        service({ serviceId: "web", status: "healthy" }),
        service({ serviceId: "api", status: "failed" }),
      ]),
    ).toBe("partial_failed");
  });

  it("marks mixed healthy and pending services as partially_healthy", () => {
    expect(
      evaluateReleaseGroupStatus([
        service({ serviceId: "web", status: "healthy" }),
        service({ serviceId: "api", status: "health_checking" }),
      ]),
    ).toBe("partially_healthy");
  });
});

describe("decidePromotion", () => {
  it("allows automatic promotion when all required services are healthy", () => {
    expect(
      decidePromotion({
        services: [
          service({ serviceId: "web" }),
          service({
            serviceId: "worker",
            status: "failed",
            requiredForPromotion: false,
          }),
        ],
        manualPartialWarningAccepted: false,
      }),
    ).toEqual({ canPromote: true, manualWarningRequired: false });
  });

  it("blocks promotion while required services are pending", () => {
    expect(
      decidePromotion({
        services: [service({ status: "health_checking" })],
        manualPartialWarningAccepted: false,
      }),
    ).toEqual({ canPromote: false, reason: "required_services_pending" });
  });

  it("blocks failed required services unless warning is accepted", () => {
    expect(
      decidePromotion({
        services: [service({ status: "failed" })],
        manualPartialWarningAccepted: false,
      }),
    ).toEqual({ canPromote: false, reason: "required_services_failed" });

    expect(
      decidePromotion({
        services: [service({ status: "failed" })],
        manualPartialWarningAccepted: true,
      }),
    ).toEqual({
      canPromote: true,
      manualWarningRequired: true,
      warning:
        "This release has failed required services. Promoting it may break traffic.",
    });
  });
});
