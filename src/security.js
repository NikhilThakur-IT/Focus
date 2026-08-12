import { validatePassword } from "./core.js";

export const DEFAULT_PBKDF2_ITERATIONS = 310_000;

export async function createPasswordRecord(
  password,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
) {
  const validation = validatePassword(password);
  if (!validation.valid) {
    throw new Error(validation.message);
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await deriveHash(password, salt, iterations);

  return {
    algorithm: "PBKDF2-SHA-256",
    iterations,
    salt: bytesToBase64(salt),
    hash: bytesToBase64(hash),
  };
}

export async function verifyPassword(password, record) {
  if (!record || record.algorithm !== "PBKDF2-SHA-256") {
    return false;
  }

  const validation = validatePassword(password);
  if (!validation.valid) {
    return false;
  }

  try {
    const salt = base64ToBytes(record.salt);
    const expected = base64ToBytes(record.hash);
    const actual = await deriveHash(password, salt, record.iterations);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

async function deriveHash(password, salt, iterations) {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations,
    },
    keyMaterial,
    256,
  );

  return new Uint8Array(bits);
}

function timingSafeEqual(left, right) {
  if (left.length !== right.length) {
    return false;
  }

  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
