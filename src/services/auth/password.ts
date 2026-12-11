import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const HASH_PREFIX = "scrypt";
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;
const SALT_HEX_REGEX = /^[0-9a-fA-F]{32}$/;
const KEY_HEX_REGEX = /^[0-9a-fA-F]{128}$/;

function scryptAsync(password: string, saltHex: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, saltHex, KEY_BYTES, SCRYPT_OPTIONS, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(derivedKey);
    });
  });
}

/**
 * Hashes a non-empty password using scrypt with a 16-byte random salt.
 */
export async function hashPassword(password: string): Promise<string> {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("Password must be a non-empty string");
  }
  const saltHex = randomBytes(SALT_BYTES).toString("hex");
  const derivedKey = await scryptAsync(password, saltHex);
  return `${HASH_PREFIX}:${saltHex}:${derivedKey.toString("hex")}`;
}

/**
 * Verifies a plaintext password against a stored `scrypt:saltHex:hashHex` digest
 * using constant-time comparison. Returns false on any format mismatch.
 */
export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  if (
    typeof password !== "string" ||
    password.length === 0 ||
    typeof stored !== "string"
  ) {
    return false;
  }

  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== HASH_PREFIX) {
    return false;
  }

  const [, saltHex, expectedHex] = parts;
  if (!SALT_HEX_REGEX.test(saltHex) || !KEY_HEX_REGEX.test(expectedHex)) {
    return false;
  }

  try {
    const derivedKey = await scryptAsync(password, saltHex);
    const expectedKey = Buffer.from(expectedHex, "hex");
    if (derivedKey.length !== expectedKey.length) {
      return false;
    }
    return timingSafeEqual(derivedKey, expectedKey);
  } catch {
    return false;
  }
}
