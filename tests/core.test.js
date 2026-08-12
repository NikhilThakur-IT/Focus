import test from "node:test";
import assert from "node:assert/strict";

import {
  createRedirectRule,
  normalizeTarget,
  passwordCharacterCount,
  REMOVAL_DELAY_MS,
  UNLOCK_DELAY_MS,
  UNLOCK_SESSION_MS,
  validatePassword,
} from "../src/core.js";

test("focus safeguards use fixed, lean timing", () => {
  assert.equal(UNLOCK_DELAY_MS, 30_000);
  assert.equal(UNLOCK_SESSION_MS, 10 * 60_000);
  assert.equal(REMOVAL_DELAY_MS, 24 * 60 * 60_000);
});

test("passwords must contain exactly 32 characters", () => {
  assert.equal(validatePassword("a".repeat(31)).valid, false);
  assert.equal(validatePassword("a".repeat(32)).valid, true);
  assert.equal(validatePassword("a".repeat(33)).valid, false);
});

test("password length counts Unicode characters, not UTF-16 code units", () => {
  const password = `${"a".repeat(31)}🔒`;
  assert.equal(passwordCharacterCount(password), 32);
  assert.equal(validatePassword(password).valid, true);
});

test("a hostname becomes a whole-site entry", () => {
  assert.deepEqual(normalizeTarget("Example.COM"), {
    kind: "site",
    value: "example.com",
    label: "example.com",
    key: "site:example.com",
  });
});

test("a root URL also becomes a whole-site entry", () => {
  assert.equal(normalizeTarget("https://example.com/").kind, "site");
});

test("a URL with a path becomes an exact-page entry", () => {
  assert.deepEqual(normalizeTarget("example.com/watch?v=42#comments"), {
    kind: "url",
    value: "https://example.com/watch?v=42",
    label: "https://example.com/watch?v=42",
    key: "url:https://example.com/watch?v=42",
  });
});

test("non-web protocols and credential URLs are rejected", () => {
  assert.throws(() => normalizeTarget("file:///tmp/example"), /http and https/);
  assert.throws(() => normalizeTarget("https://user:secret@example.com"), /username or password/);
});

test("whole-site rules match main-frame requests and redirect locally", () => {
  assert.deepEqual(
    createRedirectRule({ id: 7, kind: "site", value: "example.com" }),
    {
      id: 7,
      priority: 1,
      action: {
        type: "redirect",
        redirect: { extensionPath: "/src/blocked.html" },
      },
      condition: {
        resourceTypes: ["main_frame"],
        urlFilter: "||example.com^",
      },
    },
  );
});

test("exact-page rules escape regex characters", () => {
  const rule = createRedirectRule({
    id: 8,
    kind: "url",
    value: "https://example.com/watch?v=1.2",
  });
  assert.equal(rule.condition.regexFilter, "^https://example\\.com/watch\\?v=1\\.2$");
});
