import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./password.js";

// `describe` groups related tests together so the output is organized.
describe("hashPassword", () => {
  // `it` (alias of `test`) defines a single test case. The string says what
  // the code is expected to do, written as a sentence: "it produces a ...".
  it("produces a versioned scrypt hash string", async () => {
    const hash = await hashPassword("correct horse battery staple");

    // `expect(value).toMatch(...)` is an assertion: the test passes only if
    // the value satisfies the matcher. If it does not, the test fails.
    expect(hash).toMatch(/^scrypt\$v=1\$N=32768\$r=8\$p=1\$[^$]+\$[^$]+$/);
  });

  it("uses a random salt so the same password hashes differently", async () => {
    const a = await hashPassword("same-password-1234");
    const b = await hashPassword("same-password-1234");

    // Two hashes of the same password must differ because the salt is random.
    // This is what stops attackers from spotting reused passwords.
    expect(a).not.toBe(b);
  });
});

describe("verifyPassword", () => {
  it("returns true for the correct password", async () => {
    const password = "correct horse battery staple";
    const hash = await hashPassword(password);

    expect(await verifyPassword(password, hash)).toBe(true);
  });

  it("returns false for the wrong password", async () => {
    const hash = await hashPassword("the-real-password-99");

    expect(await verifyPassword("a-different-password", hash)).toBe(false);
  });

  it("returns false for a hash with the wrong algorithm", async () => {
    expect(await verifyPassword("whatever", "bcrypt$v=1$N=1$r=1$p=1$aa$bb")).toBe(
      false,
    );
  });

  it("returns false for a malformed/garbage hash", async () => {
    expect(await verifyPassword("whatever", "not-a-real-hash")).toBe(false);
    expect(await verifyPassword("whatever", "")).toBe(false);
  });

  it("returns false when scrypt parameters are non-numeric", async () => {
    // salt/hash present but N is not a number -> parseParam fails -> false
    expect(
      await verifyPassword("whatever", "scrypt$v=1$N=abc$r=8$p=1$c2FsdA$aGFzaA"),
    ).toBe(false);
  });
});
