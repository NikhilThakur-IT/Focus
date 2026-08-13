import {
  createRedirectRule,
  MAX_BLOCKED_ITEMS,
  normalizeTarget,
  REMOVAL_DELAY_MS,
  UNLOCK_DELAY_MS,
  UNLOCK_SESSION_MS,
  validatePassword,
} from "./core.js";
import { createPasswordRecord, verifyPassword } from "./security.js";

const REMOVAL_ALARM_PREFIX = "remove-blocked-item:";
const DEFAULTS = {
  blockedItems: [],
  nextRuleId: 1,
  passwordRecord: null,
  stats: {
    passwordEntries: 0,
    successfulUnlocks: 0,
    failedUnlocks: 0,
    lastAttemptAt: null,
    lastUnlockedAt: null,
  },
};

let requestQueue = initialize().catch(reportError);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const task = requestQueue.then(() => handleMessage(message));
  requestQueue = task.catch(() => undefined);

  task
    .then((data) => sendResponse({ ok: true, ...data }))
    .catch((error) => {
      sendResponse({ ok: false, error: error.message || "Something went wrong." });
    });
  return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm.name.startsWith(REMOVAL_ALARM_PREFIX)) {
    return;
  }

  requestQueue = requestQueue
    .then(() => finalizeExpiredRemovals())
    .catch(reportError);
});

async function initialize() {
  await Promise.all([
    chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }),
    chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }),
  ]);

  const stored = await chrome.storage.local.get(null);
  const missing = {};

  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (!(key in stored)) {
      missing[key] = value;
    }
  }

  if (Object.keys(missing).length > 0) {
    await chrome.storage.local.set(missing);
  }

  await finalizeExpiredRemovals();
  const state = await getState();
  await syncRules(state.blockedItems);
  await schedulePendingRemovalAlarms(state.blockedItems);
  await pruneUnlockSessions();
}

async function handleMessage(message) {
  switch (message?.type) {
    case "GET_PUBLIC_STATE":
      return getPublicState();
    case "SETUP_PASSWORD":
      return setupPassword(message.password);
    case "AUTHENTICATE":
      return authenticate(message.password);
    case "COMPLETE_UNLOCK":
      return completeUnlock(message.unlockToken);
    case "LOCK":
      return lockSession(message.unlockToken);
    case "GET_DASHBOARD":
      return getDashboard(message.unlockToken);
    case "ADD_TARGET":
      return addTarget(message.unlockToken, message.target);
    case "ADD_TARGETS":
      return addTargets(message.unlockToken, message.targets);
    case "QUICK_ADD_SITE":
      return quickAddSite(message.target);
    case "SCHEDULE_REMOVAL":
      return scheduleRemoval(message.unlockToken, message.id);
    case "CANCEL_REMOVAL":
      return cancelRemoval(message.unlockToken, message.id);
    case "CHANGE_PASSWORD":
      return changePassword(message.unlockToken, message.newPassword);
    default:
      throw new Error("Unknown request.");
  }
}

async function getPublicState() {
  const state = await finalizeExpiredRemovals();
  return {
    configured: Boolean(state.passwordRecord),
    blockedCount: state.blockedItems.length,
  };
}

async function setupPassword(password) {
  const state = await getState();
  if (state.passwordRecord) {
    throw new Error("A password has already been set.");
  }

  const validation = validatePassword(password);
  if (!validation.valid) {
    throw new Error(validation.message);
  }

  state.passwordRecord = await createPasswordRecord(password);
  await chrome.storage.local.set({ passwordRecord: state.passwordRecord });
  const session = await createUnlockSession({ readyImmediately: true, completed: true });

  return {
    dashboard: toDashboard(state),
    unlockToken: session.token,
    expiresAt: session.expiresAt,
  };
}

async function authenticate(password) {
  const state = await getState();
  if (!state.passwordRecord) {
    throw new Error("Create a password first.");
  }

  const success = await verifyPassword(password, state.passwordRecord);
  const now = new Date().toISOString();
  const stats = {
    ...state.stats,
    passwordEntries: state.stats.passwordEntries + 1,
    failedUnlocks: state.stats.failedUnlocks + (success ? 0 : 1),
    lastAttemptAt: now,
  };

  await chrome.storage.local.set({ stats });

  if (!success) {
    throw new Error("Incorrect password.");
  }

  const session = await createUnlockSession();
  return {
    unlockToken: session.token,
    readyAt: session.readyAt,
    expiresAt: session.expiresAt,
  };
}

async function completeUnlock(unlockToken) {
  const { sessions, session } = await getUnlockSession(unlockToken, { requireReady: true });
  const state = await finalizeExpiredRemovals();

  if (!session.completed) {
    const now = new Date().toISOString();
    state.stats = {
      ...state.stats,
      successfulUnlocks: state.stats.successfulUnlocks + 1,
      lastUnlockedAt: now,
    };
    session.completed = true;
    sessions[unlockToken] = session;

    await Promise.all([
      chrome.storage.local.set({ stats: state.stats }),
      chrome.storage.session.set({ unlockSessions: sessions }),
    ]);
  }

  return {
    dashboard: toDashboard(state),
    expiresAt: session.expiresAt,
  };
}

async function lockSession(unlockToken) {
  if (!unlockToken) {
    return {};
  }

  const sessions = await getUnlockSessions();
  delete sessions[unlockToken];
  await chrome.storage.session.set({ unlockSessions: sessions });
  return {};
}

async function getDashboard(unlockToken) {
  await requireCompletedSession(unlockToken);
  const state = await finalizeExpiredRemovals();
  return { dashboard: toDashboard(state) };
}

async function addTarget(unlockToken, rawTarget) {
  await requireCompletedSession(unlockToken);
  const state = await finalizeExpiredRemovals();
  const result = await addTargetToState(state, rawTarget);
  return { dashboard: toDashboard(result.state) };
}

async function addTargets(unlockToken, rawTargets) {
  await requireCompletedSession(unlockToken);
  const state = await finalizeExpiredRemovals();
  if (!Array.isArray(rawTargets) || rawTargets.length === 0) {
    throw new Error("Choose at least one website to block.");
  }

  const uniqueTargets = [];
  const knownKeys = new Set(state.blockedItems.map((item) => item.key));
  for (const rawTarget of rawTargets) {
    const target = normalizeTarget(rawTarget);
    if (!knownKeys.has(target.key)) {
      uniqueTargets.push(target);
      knownKeys.add(target.key);
    }
  }

  if (state.blockedItems.length + uniqueTargets.length > MAX_BLOCKED_ITEMS) {
    throw new Error(`The block list supports up to ${MAX_BLOCKED_ITEMS} entries.`);
  }

  const now = new Date().toISOString();
  const additions = uniqueTargets.map((target, index) => ({
    ...target,
    id: state.nextRuleId + index,
    createdAt: now,
  }));
  const blockedItems = [...state.blockedItems, ...additions];
  await syncRules(blockedItems);
  await chrome.storage.local.set({
    blockedItems,
    nextRuleId: state.nextRuleId + additions.length,
  });
  state.blockedItems = blockedItems;
  state.nextRuleId += additions.length;

  return { dashboard: toDashboard(state), addedCount: additions.length };
}

async function quickAddSite(rawTarget) {
  const state = await finalizeExpiredRemovals();
  if (!state.passwordRecord) {
    throw new Error("Set up Focus before blocking a site.");
  }

  const target = normalizeTarget(rawTarget);
  if (target.kind !== "site") {
    throw new Error("Quick block supports website domains only.");
  }

  const duplicate = state.blockedItems.find((item) => item.key === target.key);
  if (duplicate) {
    return {
      alreadyBlocked: true,
      blockedCount: state.blockedItems.length,
    };
  }

  const result = await addTargetToState(state, rawTarget);
  return {
    alreadyBlocked: false,
    blockedCount: result.state.blockedItems.length,
  };
}

async function addTargetToState(state, rawTarget) {
  if (state.blockedItems.length >= MAX_BLOCKED_ITEMS) {
    throw new Error(`The block list supports up to ${MAX_BLOCKED_ITEMS} entries.`);
  }

  const target = normalizeTarget(rawTarget);
  if (state.blockedItems.some((item) => item.key === target.key)) {
    throw new Error("That website is already on the block list.");
  }

  const item = {
    ...target,
    id: state.nextRuleId,
    createdAt: new Date().toISOString(),
  };
  const blockedItems = [...state.blockedItems, item];

  await syncRules(blockedItems);
  await chrome.storage.local.set({
    blockedItems,
    nextRuleId: state.nextRuleId + 1,
  });

  state.blockedItems = blockedItems;
  state.nextRuleId += 1;
  return { state, item };
}

async function scheduleRemoval(unlockToken, rawId) {
  await requireCompletedSession(unlockToken);
  const state = await finalizeExpiredRemovals();
  const id = Number(rawId);
  const item = state.blockedItems.find((entry) => entry.id === id);

  if (!item) {
    throw new Error("That block-list entry no longer exists.");
  }
  if (item.removeAfter) {
    throw new Error("Removal is already in its cooling-off period.");
  }

  const now = Date.now();
  const blockedItems = state.blockedItems.map((entry) =>
    entry.id === id
      ? {
          ...entry,
          removalScheduledAt: new Date(now).toISOString(),
          removeAfter: new Date(now + REMOVAL_DELAY_MS).toISOString(),
        }
      : entry,
  );
  const removeAfter = blockedItems.find((entry) => entry.id === id).removeAfter;

  await Promise.all([
    chrome.storage.local.set({ blockedItems }),
    chrome.alarms.create(removalAlarmName(id), { when: Date.parse(removeAfter) }),
  ]);

  state.blockedItems = blockedItems;
  return { dashboard: toDashboard(state) };
}

async function cancelRemoval(unlockToken, rawId) {
  await requireCompletedSession(unlockToken);
  const state = await finalizeExpiredRemovals();
  const id = Number(rawId);
  const item = state.blockedItems.find((entry) => entry.id === id);

  if (!item?.removeAfter) {
    throw new Error("That removal request no longer exists.");
  }

  const blockedItems = state.blockedItems.map((entry) => {
    if (entry.id !== id) {
      return entry;
    }
    const { removalScheduledAt: _scheduled, removeAfter: _after, ...kept } = entry;
    return kept;
  });

  await Promise.all([
    chrome.storage.local.set({ blockedItems }),
    chrome.alarms.clear(removalAlarmName(id)),
  ]);

  state.blockedItems = blockedItems;
  return { dashboard: toDashboard(state) };
}

async function changePassword(unlockToken, newPassword) {
  await requireCompletedSession(unlockToken);
  const state = await getState();
  const validation = validatePassword(newPassword);
  if (!validation.valid) {
    throw new Error(validation.message);
  }

  state.passwordRecord = await createPasswordRecord(newPassword);
  await chrome.storage.local.set({ passwordRecord: state.passwordRecord });
  return { dashboard: toDashboard(state) };
}

async function finalizeExpiredRemovals() {
  const state = await getState();
  const now = Date.now();
  const expired = state.blockedItems.filter(
    (item) => item.removeAfter && Date.parse(item.removeAfter) <= now,
  );

  if (expired.length === 0) {
    return state;
  }

  const expiredIds = new Set(expired.map((item) => item.id));
  const blockedItems = state.blockedItems.filter((item) => !expiredIds.has(item.id));
  await syncRules(blockedItems);
  await chrome.storage.local.set({ blockedItems });
  state.blockedItems = blockedItems;
  return state;
}

async function schedulePendingRemovalAlarms(blockedItems) {
  const now = Date.now();
  await Promise.all(
    blockedItems
      .filter((item) => item.removeAfter && Date.parse(item.removeAfter) > now)
      .map((item) =>
        chrome.alarms.create(removalAlarmName(item.id), {
          when: Date.parse(item.removeAfter),
        }),
      ),
  );
}

function removalAlarmName(id) {
  return `${REMOVAL_ALARM_PREFIX}${id}`;
}

async function createUnlockSession({ readyImmediately = false, completed = false } = {}) {
  const now = Date.now();
  const readyAt = readyImmediately ? now : now + UNLOCK_DELAY_MS;
  const session = {
    token: randomToken(),
    readyAt,
    expiresAt: readyAt + UNLOCK_SESSION_MS,
    completed,
  };
  const sessions = await getUnlockSessions();
  sessions[session.token] = {
    readyAt: session.readyAt,
    expiresAt: session.expiresAt,
    completed: session.completed,
  };
  await chrome.storage.session.set({ unlockSessions: sessions });
  return session;
}

async function requireCompletedSession(unlockToken) {
  const { session } = await getUnlockSession(unlockToken, { requireReady: true });
  if (!session.completed) {
    throw new Error("Finish the unlock pause before changing settings.");
  }
  return session;
}

async function getUnlockSession(unlockToken, { requireReady = false } = {}) {
  const sessions = await getUnlockSessions();
  const now = Date.now();

  for (const [token, session] of Object.entries(sessions)) {
    if (session.expiresAt <= now) {
      delete sessions[token];
    }
  }

  const session = sessions[unlockToken];
  if (!session) {
    await chrome.storage.session.set({ unlockSessions: sessions });
    throw new Error("Your settings are locked. Unlock again to continue.");
  }
  if (requireReady && session.readyAt > now) {
    throw new Error(`Wait ${Math.ceil((session.readyAt - now) / 1000)} more seconds.`);
  }

  return { sessions, session };
}

async function pruneUnlockSessions() {
  const sessions = await getUnlockSessions();
  const now = Date.now();
  const activeSessions = Object.fromEntries(
    Object.entries(sessions).filter(([, session]) => session.expiresAt > now),
  );
  await chrome.storage.session.set({ unlockSessions: activeSessions });
}

async function getUnlockSessions() {
  const stored = await chrome.storage.session.get({ unlockSessions: {} });
  return stored.unlockSessions ?? {};
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function getState() {
  const stored = await chrome.storage.local.get(DEFAULTS);
  return {
    ...DEFAULTS,
    ...stored,
    blockedItems: Array.isArray(stored.blockedItems) ? stored.blockedItems : [],
    stats: { ...DEFAULTS.stats, ...(stored.stats ?? {}) },
  };
}

function toDashboard(state) {
  return {
    blockedItems: state.blockedItems,
    stats: state.stats,
  };
}

async function syncRules(blockedItems) {
  const existingRules = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existingRules.map((rule) => rule.id),
    addRules: blockedItems.map(createRedirectRule),
  });
}

function reportError(error) {
  console.error("Focus:", error);
}
