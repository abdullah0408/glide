import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { promisify } from "node:util";

const KEY_LENGTH = 64;
const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;
const PASSWORD_HASH_VERSION = "v=1";

const scryptAsync = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

function scryptOptions(
  cost = SCRYPT_N,
  blockSize = SCRYPT_R,
  parallelization = SCRYPT_P,
): ScryptOptions {
  return {
    N: cost,
    r: blockSize,
    p: parallelization,
    maxmem: SCRYPT_MAXMEM,
  };
}

function parseParam(value: string | undefined, prefix: string): number | null {
  if (!value?.startsWith(prefix)) {
    return null;
  }

  const parsed = Number(value.slice(prefix.length));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derivedKey = await scryptAsync(
    password,
    salt,
    KEY_LENGTH,
    scryptOptions(),
  );

  return [
    "scrypt",
    PASSWORD_HASH_VERSION,
    `N=${SCRYPT_N}`,
    `r=${SCRYPT_R}`,
    `p=${SCRYPT_P}`,
    salt.toString("base64url"),
    derivedKey.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  encodedHash: string,
): Promise<boolean> {
  const [
    algorithm,
    version,
    costValue,
    blockSizeValue,
    parallelizationValue,
    saltValue,
    hashValue,
  ] = encodedHash.split("$");

  if (
    algorithm !== "scrypt" ||
    version !== PASSWORD_HASH_VERSION ||
    !saltValue ||
    !hashValue
  ) {
    return false;
  }

  const cost = parseParam(costValue, "N=");
  const blockSize = parseParam(blockSizeValue, "r=");
  const parallelization = parseParam(parallelizationValue, "p=");

  if (!cost || !blockSize || !parallelization) {
    return false;
  }

  const expected = Buffer.from(hashValue, "base64url");
  const salt = Buffer.from(saltValue, "base64url");

  if (expected.length !== KEY_LENGTH || salt.length === 0) {
    return false;
  }

  const actual = await scryptAsync(
    password,
    salt,
    KEY_LENGTH,
    scryptOptions(cost, blockSize, parallelization),
  );

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
