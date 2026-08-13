import test from "node:test";
import assert from "node:assert/strict";

test("service worker adds friction to unlocks and removals while keeping blocking easy", async () => {
  const localStorage = {};
  const sessionStorage = {};
  const alarms = new Map();
  let dynamicRules = [];
  let messageListener;
  let alarmListener;

  const makeStorageArea = (storage) => ({
    async get(keys) {
      if (keys === null) {
        return structuredClone(storage);
      }
      if (Array.isArray(keys)) {
        return Object.fromEntries(keys.map((key) => [key, storage[key]]));
      }
      if (typeof keys === "object") {
        return Object.fromEntries(
          Object.entries(keys).map(([key, fallback]) => [
            key,
            key in storage ? structuredClone(storage[key]) : structuredClone(fallback),
          ]),
        );
      }
      return { [keys]: storage[keys] };
    },
    async set(values) {
      Object.assign(storage, structuredClone(values));
    },
    async setAccessLevel() {},
  });

  globalThis.chrome = {
    storage: {
      local: makeStorageArea(localStorage),
      session: makeStorageArea(sessionStorage),
    },
    alarms: {
      async create(name, info) {
        alarms.set(name, structuredClone(info));
      },
      async clear(name) {
        return alarms.delete(name);
      },
      onAlarm: {
        addListener(listener) {
          alarmListener = listener;
        },
      },
    },
    declarativeNetRequest: {
      async getDynamicRules() {
        return structuredClone(dynamicRules);
      },
      async updateDynamicRules({ removeRuleIds, addRules }) {
        dynamicRules = dynamicRules
          .filter((rule) => !removeRuleIds.includes(rule.id))
          .concat(structuredClone(addRules));
      },
    },
    runtime: {
      onMessage: {
        addListener(listener) {
          messageListener = listener;
        },
      },
    },
  };

  await import(`../src/service-worker.js?test=${Date.now()}`);

  const send = (message) =>
    new Promise((resolve) => {
      assert.equal(messageListener(message, {}, resolve), true);
    });

  const password = "correct-horse-battery-staple!!xy";
  const wrongPassword = "wrong---horse-battery-staple!!xy";

  const setup = await send({ type: "SETUP_PASSWORD", password });
  assert.equal(setup.ok, true);
  assert.equal(JSON.stringify(localStorage.passwordRecord).includes(password), false);
  assert.ok(setup.unlockToken);

  const initialAdd = await send({
    type: "ADD_TARGET",
    unlockToken: setup.unlockToken,
    target: "example.com",
  });
  assert.equal(initialAdd.ok, true);
  assert.equal(dynamicRules[0].condition.urlFilter, "||example.com^");

  const categoryAdd = await send({
    type: "ADD_TARGETS",
    unlockToken: setup.unlockToken,
    targets: ["social.example", "video.example", "social.example", "example.com"],
  });
  assert.equal(categoryAdd.ok, true);
  assert.equal(categoryAdd.addedCount, 2, "batch adds are deduplicated");
  assert.equal(categoryAdd.dashboard.blockedItems.length, 3);
  assert.equal(new Set(dynamicRules.map((rule) => rule.id)).size, 3);

  await send({ type: "LOCK", unlockToken: setup.unlockToken });
  const rejectedAdd = await send({
    type: "ADD_TARGET",
    unlockToken: setup.unlockToken,
    target: "locked.example",
  });
  assert.equal(rejectedAdd.ok, false);

  const failedUnlock = await send({ type: "AUTHENTICATE", password: wrongPassword });
  assert.equal(failedUnlock.ok, false);
  assert.equal(failedUnlock.error, "Incorrect password.");

  const acceptedPassword = await send({ type: "AUTHENTICATE", password });
  assert.equal(acceptedPassword.ok, true);
  assert.ok(acceptedPassword.readyAt > Date.now());

  const tooSoon = await send({
    type: "COMPLETE_UNLOCK",
    unlockToken: acceptedPassword.unlockToken,
  });
  assert.equal(tooSoon.ok, false);
  assert.match(tooSoon.error, /Wait \d+ more seconds/);

  sessionStorage.unlockSessions[acceptedPassword.unlockToken].readyAt = Date.now() - 1;
  const unlocked = await send({
    type: "COMPLETE_UNLOCK",
    unlockToken: acceptedPassword.unlockToken,
  });
  assert.equal(unlocked.ok, true);
  assert.deepEqual(
    {
      entries: unlocked.dashboard.stats.passwordEntries,
      successes: unlocked.dashboard.stats.successfulUnlocks,
      failures: unlocked.dashboard.stats.failedUnlocks,
    },
    { entries: 2, successes: 1, failures: 1 },
  );

  const removal = await send({
    type: "SCHEDULE_REMOVAL",
    unlockToken: acceptedPassword.unlockToken,
    id: initialAdd.dashboard.blockedItems[0].id,
  });
  assert.equal(removal.ok, true);
  assert.ok(Date.parse(removal.dashboard.blockedItems[0].removeAfter) > Date.now());
  assert.equal(dynamicRules.length, 3, "the rule stays active during cooling off");
  assert.equal(alarms.size, 1);

  const cancelled = await send({
    type: "CANCEL_REMOVAL",
    unlockToken: acceptedPassword.unlockToken,
    id: initialAdd.dashboard.blockedItems[0].id,
  });
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.dashboard.blockedItems[0].removeAfter, undefined);
  assert.equal(dynamicRules.length, 3);
  assert.equal(alarms.size, 0);

  const quickAdd = await send({ type: "QUICK_ADD_SITE", target: "quick.example" });
  assert.equal(quickAdd.ok, true);
  assert.equal(quickAdd.alreadyBlocked, false);
  assert.equal(dynamicRules.length, 4);

  const duplicateQuickAdd = await send({ type: "QUICK_ADD_SITE", target: "quick.example" });
  assert.equal(duplicateQuickAdd.ok, true);
  assert.equal(duplicateQuickAdd.alreadyBlocked, true);
  assert.equal(dynamicRules.length, 4);

  assert.equal(typeof alarmListener, "function");
  delete globalThis.chrome;
});
