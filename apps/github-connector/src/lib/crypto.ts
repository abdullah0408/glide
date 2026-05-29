import {
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export function randomId(prefix: string): string {
  return `${prefix}_${randomBytes(18).toString("base64url")}`;
}

export function randomSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const aBytes = Buffer.from(a);
  const bBytes = Buffer.from(b);

  return aBytes.length === bBytes.length && timingSafeEqual(aBytes, bBytes);
}
