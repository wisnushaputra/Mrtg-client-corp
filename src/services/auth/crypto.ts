import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/;
const IV_HEX_REGEX = /^[0-9a-fA-F]{24}$/;
const AUTH_TAG_HEX_REGEX = /^[0-9a-fA-F]{32}$/;
const HEX_EVEN_REGEX = /^([0-9a-fA-F]{2})*$/;

function deriveAes256Key(keyHexOrSecret: string): Buffer {
  if (typeof keyHexOrSecret !== "string") {
    throw new Error("Encryption key must be a string");
  }
  const trimmed = keyHexOrSecret.trim();
  if (HEX_64_REGEX.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  if (Buffer.byteLength(keyHexOrSecret, "utf8") >= 32) {
    return createHash("sha256").update(keyHexOrSecret, "utf8").digest();
  }
  throw new Error(
    "Encryption key must be a 64-char hex string or at least 32 UTF-8 bytes"
  );
}

/**
 * Encrypts a UTF-8 plaintext secret with AES-256-GCM.
 * Output format: `ivHex:authTagHex:cipherHex`.
 */
export function encryptSecret(plaintext: string, keyHexOrSecret: string): string {
  if (typeof plaintext !== "string") {
    throw new Error("Plaintext must be a string");
  }
  const key = deriveAes256Key(keyHexOrSecret);
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const cipherHex =
    cipher.update(plaintext, "utf8", "hex") + cipher.final("hex");
  const authTagHex = cipher.getAuthTag().toString("hex");
  return `${iv.toString("hex")}:${authTagHex}:${cipherHex}`;
}

/**
 * Decrypts and authenticates an `ivHex:authTagHex:cipherHex` AES-256-GCM payload.
 * Throws if the payload is malformed or authentication fails.
 */
export function decryptSecret(payload: string, keyHexOrSecret: string): string {
  if (typeof payload !== "string") {
    throw new Error("Encrypted payload must be a string");
  }
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format");
  }

  const [ivHex, authTagHex, cipherHex] = parts;
  if (
    !IV_HEX_REGEX.test(ivHex) ||
    !AUTH_TAG_HEX_REGEX.test(authTagHex) ||
    !HEX_EVEN_REGEX.test(cipherHex)
  ) {
    throw new Error("Invalid encrypted secret encoding");
  }

  const key = deriveAes256Key(keyHexOrSecret);
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  if (authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error("Invalid GCM auth tag length");
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  return decipher.update(cipherHex, "hex", "utf8") + decipher.final("utf8");
}
