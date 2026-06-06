export type ImageDistributionInput = {
  registryHost: string;
  buildServerId: string | null;
  deployServerId: string | null;
};

export type ImageDistributionPlan =
  | {
      mode: "local";
      requiresRegistry: false;
      requiresTransfer: false;
    }
  | {
      mode: "registry";
      requiresRegistry: true;
      requiresTransfer: false;
      registryHost: string;
    }
  | {
      mode: "transfer";
      requiresRegistry: false;
      requiresTransfer: true;
    };

export function chooseImageDistribution(
  input: ImageDistributionInput,
): ImageDistributionPlan {
  const registryHost = input.registryHost.trim();

  if (registryHost) {
    return {
      mode: "registry",
      requiresRegistry: true,
      requiresTransfer: false,
      registryHost,
    };
  }

  if (
    input.buildServerId &&
    input.deployServerId &&
    input.buildServerId !== input.deployServerId
  ) {
    return {
      mode: "transfer",
      requiresRegistry: false,
      requiresTransfer: true,
    };
  }

  return {
    mode: "local",
    requiresRegistry: false,
    requiresTransfer: false,
  };
}

export function imageRetentionLimit(value: number | null | undefined): number {
  if (!Number.isInteger(value) || value === null || value === undefined) {
    return 5;
  }

  return Math.max(1, value);
}
