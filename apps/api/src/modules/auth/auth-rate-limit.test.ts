import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkRateLimit, clearRateLimit } from "./auth-rate-limit.js";

const OPTIONS = { maxAttempts: 3, windowMs: 60_000 };

// The limiter reads Date.now(). Fake timers let us control "current time" so
// the test is deterministic instead of depending on the real clock.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("checkRateLimit", () => {
  it("allows attempts up to the limit, then blocks", () => {
    const key = "login:1.1.1.1:a@b.com";

    expect(checkRateLimit(key, OPTIONS)).toEqual({ allowed: true });
    expect(checkRateLimit(key, OPTIONS)).toEqual({ allowed: true });
    expect(checkRateLimit(key, OPTIONS)).toEqual({ allowed: true });

    const blocked = checkRateLimit(key, OPTIONS);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) {
      expect(blocked.retryAfterSeconds).toBe(60);
    }
  });

  it("isolates limits by key", () => {
    // Exhaust one key...
    for (let i = 0; i < 4; i += 1) checkRateLimit("key-A", OPTIONS);
    // ...a different key is still allowed.
    expect(checkRateLimit("key-B", OPTIONS)).toEqual({ allowed: true });
  });

  it("resets after the window passes", () => {
    const key = "reset-key";
    for (let i = 0; i < 4; i += 1) checkRateLimit(key, OPTIONS);
    expect(checkRateLimit(key, OPTIONS).allowed).toBe(false);

    // Move the clock past the window; the bucket should reset.
    vi.advanceTimersByTime(60_001);
    expect(checkRateLimit(key, OPTIONS)).toEqual({ allowed: true });
  });
});

describe("clearRateLimit", () => {
  it("forgets a key so attempts start fresh", () => {
    const key = "clear-key";
    for (let i = 0; i < 4; i += 1) checkRateLimit(key, OPTIONS);
    expect(checkRateLimit(key, OPTIONS).allowed).toBe(false);

    clearRateLimit(key);

    expect(checkRateLimit(key, OPTIONS)).toEqual({ allowed: true });
  });
});
