const GIT_URL_PATTERN =
  /^(https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?|git@github\.com:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?)$/;

type DetectFrameworkInput = {
  repositoryUrl: string;
};

type ValidationResult =
  | {
      success: true;
      data: DetectFrameworkInput;
    }
  | {
      success: false;
      error: string;
    };

function normalizeText(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new Error(`${field} must be a string`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${field} is required`);
  }

  return trimmed;
}

export function validateDetectFrameworkRequest(
  body: unknown,
): ValidationResult {
  const data = body as Record<string, unknown>;

  try {
    const repositoryUrl = normalizeText(data.repositoryUrl, "repositoryUrl");

    if (!GIT_URL_PATTERN.test(repositoryUrl)) {
      throw new Error("repositoryUrl must be a GitHub repository URL");
    }

    return {
      success: true,
      data: {
        repositoryUrl,
      },
    };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "invalid framework detection",
    };
  }
}
