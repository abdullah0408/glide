import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import {
  clearSessionCookie,
  getSessionToken,
  SESSION_COOKIE_NAME,
} from "./session-cookie.js";
import { setSessionCookie } from "./session-cookie.js";

// These helpers build the smallest fake Express objects the code touches.
// We only implement the bits the functions actually use, then cast the type.
function fakeRequest(overrides: Partial<Request> = {}): Request {
  return {
    headers: {},
    secure: false,
    ...overrides,
  } as unknown as Request;
}

function fakeResponse(): { res: Response; getHeader: () => string } {
  let setCookie = "";
  const res = {
    // `vi.fn(...)` is a spy: it records calls and runs the given implementation.
    setHeader: vi.fn((name: string, value: string) => {
      if (name === "Set-Cookie") setCookie = value;
    }),
  } as unknown as Response;

  return { res, getHeader: () => setCookie };
}

describe("getSessionToken", () => {
  it("returns the token from the cookie header", () => {
    const request = fakeRequest({
      headers: { cookie: `${SESSION_COOKIE_NAME}=abc123; other=x` },
    });

    expect(getSessionToken(request)).toBe("abc123");
  });

  it("URL-decodes the cookie value", () => {
    const request = fakeRequest({
      headers: { cookie: `${SESSION_COOKIE_NAME}=a%2Bb%3Dc` },
    });

    expect(getSessionToken(request)).toBe("a+b=c");
  });

  it("returns null when no cookie header is present", () => {
    expect(getSessionToken(fakeRequest())).toBeNull();
  });

  it("returns null when the session cookie is absent", () => {
    const request = fakeRequest({ headers: { cookie: "other=1; another=2" } });

    expect(getSessionToken(request)).toBeNull();
  });

  it("returns null when the session cookie has an empty value", () => {
    const request = fakeRequest({
      headers: { cookie: `${SESSION_COOKIE_NAME}=` },
    });

    expect(getSessionToken(request)).toBeNull();
  });
});

describe("setSessionCookie", () => {
  it("writes a hardened HttpOnly cookie", () => {
    const { res, getHeader } = fakeResponse();
    const expires = new Date(Date.now() + 60_000);

    setSessionCookie(fakeRequest(), res, "tok-123", expires);

    const header = getHeader();
    expect(header).toContain(`${SESSION_COOKIE_NAME}=tok-123`);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Path=/");
    expect(header).toContain("Max-Age=");
  });

  it("omits Secure on plain http but adds it behind an https proxy", () => {
    const expires = new Date(Date.now() + 60_000);

    const plain = fakeResponse();
    setSessionCookie(fakeRequest({ secure: false }), plain.res, "t", expires);
    expect(plain.getHeader()).not.toContain("Secure");

    const https = fakeResponse();
    setSessionCookie(
      fakeRequest({ headers: { "x-forwarded-proto": "https" } }),
      https.res,
      "t",
      expires,
    );
    expect(https.getHeader()).toContain("Secure");
  });
});

describe("clearSessionCookie", () => {
  it("writes an expired empty cookie", () => {
    const { res, getHeader } = fakeResponse();

    clearSessionCookie(fakeRequest(), res);

    const header = getHeader();
    expect(header).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(header).toContain("Max-Age=0");
    expect(header).toContain("Expires=Thu, 01 Jan 1970");
  });
});
