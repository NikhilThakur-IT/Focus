import test from "node:test";
import assert from "node:assert/strict";

import { createPasswordRecord, verifyPassword } from "../src/security.js";

const PASSWORD = "correct-horse-battery-staple!!xy";
const WRONG_PASSWORD = "wrong---horse-battery-staple!!xy";

test("password records contain a salt and hash, not the password", async () => {
  const record = await createPasswordRecord(PASSWORD, 1_000);
  const serialized = JSON.stringify(record);

  assert.equal(record.algorithm, "PBKDF2-SHA-256");
  assert.equal(record.iterations, 1_000);
  assert.ok(record.salt.length > 0);
  assert.ok(record.hash.length > 0);
  assert.equal(serialized.includes(PASSWORD), false);
});

test("password verification accepts only the matching 32-character value", async () => {
  const record = await createPasswordRecord(PASSWORD, 1_000);

  assert.equal(await verifyPassword(PASSWORD, record), true);
  assert.equal(await verifyPassword(WRONG_PASSWORD, record), false);
  assert.equal(await verifyPassword("short", record), false);
});
