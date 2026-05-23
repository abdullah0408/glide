import { createHmac, timingSafeEqual } from "node:crypto";

const signatureWindowSeconds = 300;
const usedNonces = new Map<string, number>();

function safeEqualHex(expected: string, received: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(expected) || !/^[a-f0-9]{64}$/i.test(received)) {
    return false;
  }

  const left = Buffer.from(expected, "hex");
  const right = Buffer.from(received, "hex");

  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifySignature(input: {
  secret: string;
  method: string;
  path: string;
  timestamp: string;
  nonce: string;
  rawBody: string;
  signatureHeader: string;
}): boolean {
  const now = Math.floor(Date.now() / 1000);
  const requestTime = Number(input.timestamp);

  if (!Number.isInteger(requestTime)) {
    return false;
  }

  if (Math.abs(now - requestTime) > signatureWindowSeconds) {
    return false;
  }

  if (!input.nonce) {
    return false;
  }

  const canonical = [
    input.method.toUpperCase(),
    input.path,
    input.timestamp,
    input.nonce,
    input.rawBody,
  ].join("\n");

  const expected = createHmac("sha256", input.secret)
    .update(canonical)
    .digest("hex");
  const received = input.signatureHeader.replace(/^sha256=/, "");

  return safeEqualHex(expected, received);
}

export function acceptNonce(workerId: string, nonce: string): boolean {
  const now = Math.floor(Date.now() / 1000);
  const key = `${workerId}:${nonce}`;

  for (const [storedKey, expiresAt] of usedNonces) {
    if (expiresAt <= now) {
      usedNonces.delete(storedKey);
    }
  }

  if (usedNonces.has(key)) {
    return false;
  }

  usedNonces.set(key, now + signatureWindowSeconds);
  return true;
}
