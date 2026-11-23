const encoder = new TextEncoder();
const decoder = new TextDecoder();

const HKDF_SALT = encoder.encode("proxy-router:aes-gcm:salt:v2");
const HKDF_INFO = encoder.encode("proxy-router:secret-encryption:v2");

export function generateSecureToken(byteLength = 24): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Constant-time string comparison using fixed-size SHA-256 digests
 * to prevent both timing leaks and length oracle leaks.
 */
export async function timingSafeStringEqual(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: ArrayBufferView | ArrayBuffer, b: ArrayBufferView | ArrayBuffer) => boolean;
  };
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(hashA, hashB);
  }
  const arrA = new Uint8Array(hashA);
  const arrB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < arrA.length; i++) {
    diff |= arrA[i] ^ arrB[i];
  }
  return diff === 0;
}

async function deriveLegacyV1Key(secret: string): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return crypto.subtle.importKey("raw", keyMaterial, { name: "AES-GCM" }, false, ["decrypt"]);
}

async function deriveHkdfV2Key(secret: string): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: HKDF_SALT,
      info: HKDF_INFO,
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Encrypts plaintext with AES-256-GCM using an HKDF-SHA256 derived key and fresh 96-bit IV.
 * Optional `aad` binds ciphertext to its record context (e.g. row ID or KV key).
 */
export async function encryptSecret(
  plaintext: string,
  keySecret: string,
  aad?: string
): Promise<string> {
  const key = await deriveHkdfV2Key(keySecret);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const params = aad
    ? { name: "AES-GCM", iv, additionalData: encoder.encode(aad) }
    : { name: "AES-GCM", iv };

  const ciphertext = await crypto.subtle.encrypt(params, key, encoder.encode(plaintext));
  return `v2:${base64UrlEncode(iv)}:${base64UrlEncode(new Uint8Array(ciphertext))}`;
}

/**
 * Decrypts v2 (HKDF + optional AAD) or legacy v1 (SHA-256) ciphertexts.
 * Fails closed on unrecognized or unencrypted payloads.
 */
export async function decryptSecret(
  encoded: string,
  keySecret: string,
  aad?: string
): Promise<string> {
  const parts = encoded.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted payload format");
  }
  const [version, ivB64, ctB64] = parts;
  const iv = new Uint8Array(base64UrlDecode(ivB64));
  const ciphertext = new Uint8Array(base64UrlDecode(ctB64));

  if (version === "v2") {
    const key = await deriveHkdfV2Key(keySecret);
    const params = aad
      ? { name: "AES-GCM", iv, additionalData: encoder.encode(aad) }
      : { name: "AES-GCM", iv };
    const plaintext = await crypto.subtle.decrypt(params, key, ciphertext);
    return decoder.decode(plaintext);
  }

  if (version === "v1") {
    const key = await deriveLegacyV1Key(keySecret);
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    return decoder.decode(plaintext);
  }

  throw new Error(`Unsupported ciphertext version: ${version}`);
}

export async function signHmac(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return base64UrlEncode(new Uint8Array(signature));
}

export async function verifyHmac(
  message: string,
  signature: string,
  secret: string
): Promise<boolean> {
  const expected = await signHmac(message, secret);
  return timingSafeStringEqual(signature, expected);
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
