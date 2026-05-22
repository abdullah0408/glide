type RateLimitOptions = {
  maxAttempts: number;
  windowMs: number;
};

type Bucket = {
  attempts: number;
  resetAt: number;
};

const buckets = new Map<string, Bucket>();

export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, {
      attempts: 1,
      resetAt: now + options.windowMs,
    });

    return { allowed: true };
  }

  if (existing.attempts >= options.maxAttempts) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((existing.resetAt - now) / 1000),
    };
  }

  existing.attempts += 1;
  buckets.set(key, existing);

  return { allowed: true };
}

export function clearRateLimit(key: string): void {
  buckets.delete(key);
}
