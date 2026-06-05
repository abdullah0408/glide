export const DEFAULT_ENVIRONMENT_NAME = "production";
export const DEFAULT_ENVIRONMENT_SLUG = "production";
export const DEFAULT_RELEASE_RETENTION_COUNT = 3;
export const DEFAULT_IMAGE_RETENTION_COUNT = 5;
export const DEFAULT_LOG_RETENTION_DAYS = 30;

export type EnvironmentDefaults = {
  name: string;
  slug: string;
  environmentVariables: string;
  releaseRetentionCount: number;
  imageRetentionCount: number;
  logRetentionDays: number;
};

export function defaultEnvironmentDefaults(): EnvironmentDefaults {
  return {
    name: DEFAULT_ENVIRONMENT_NAME,
    slug: DEFAULT_ENVIRONMENT_SLUG,
    environmentVariables: "",
    releaseRetentionCount: DEFAULT_RELEASE_RETENTION_COUNT,
    imageRetentionCount: DEFAULT_IMAGE_RETENTION_COUNT,
    logRetentionDays: DEFAULT_LOG_RETENTION_DAYS,
  };
}
