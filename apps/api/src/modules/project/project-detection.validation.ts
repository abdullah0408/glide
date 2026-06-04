import { z } from "zod/v4";

const GIT_URL_PATTERN =
  /^(https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?|git@github\.com:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?)$/;

type DetectFrameworkInput = {
  repositoryUrl: string;
};

type ValidationResult<T> =
  | {
      success: true;
      data: T;
    }
  | {
      success: false;
      error: string;
    };

const schema = z.object({
  repositoryUrl: z
    .string({ error: "repositoryUrl must be a string" })
    .trim()
    .min(1, { error: "repositoryUrl is required" })
    .regex(GIT_URL_PATTERN, {
      error: "repositoryUrl must be a GitHub repository URL",
    }),
});

export function validateDetectFrameworkRequest(
  body: unknown,
): ValidationResult<DetectFrameworkInput> {
  const parsed = schema.safeParse(body);
  return parsed.success
    ? { success: true, data: parsed.data }
    : {
        success: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
}
