import { PASSWORD_LENGTH, passwordCharacterCount, validatePassword } from "./core.js";

const screens = {
  loading: document.querySelector("#loading-screen"),
  setup: document.querySelector("#setup-screen"),
  locked: document.querySelector("#locked-screen"),
  delay: document.querySelector("#unlock-delay-screen"),
  dashboard: document.querySelector("#dashboard"),
};

const lockButton = document.querySelector("#lock-button");
const setupForm = document.querySelector("#setup-form");
const setupPassword = document.querySelector("#setup-password");
const setupConfirm = document.querySelector("#setup-confirm");
const setupCount = document.querySelector("#setup-count");
const setupError = document.querySelector("#setup-error");
const unlockForm = document.querySelector("#unlock-form");
const unlockPassword = document.querySelector("#unlock-password");
const unlockError = document.querySelector("#unlock-error");
const unlockCountdown = document.querySelector("#unlock-countdown");
const completeUnlockButton = document.querySelector("#complete-unlock");
const cancelUnlockButton = document.querySelector("#cancel-unlock");
const delayMessage = document.querySelector("#delay-message");
const addForm = document.querySelector("#add-form");
const targetInput = document.querySelector("#target-input");
const addMessage = document.querySelector("#add-message");
const blockedList = document.querySelector("#blocked-list");
const blockedCount = document.querySelector("#blocked-count");
const emptyState = document.querySelector("#empty-state");
const passwordEntries = document.querySelector("#password-entries");
const successfulUnlocks = document.querySelector("#successful-unlocks");
const failedUnlocks = document.querySelector("#failed-unlocks");
const lastUnlocked = document.querySelector("#last-unlocked");
const changePasswordForm = document.querySelector("#change-password-form");
const newPassword = document.querySelector("#new-password");
const newPasswordConfirm = document.querySelector("#new-password-confirm");
const newPasswordCount = document.querySelector("#new-password-count");
const changePasswordMessage = document.querySelector("#change-password-message");

let unlockToken = "";
let readyAt = 0;
let expiresAt = 0;
let countdownTimer;
let autoLockTimer;

setupPassword.addEventListener("input", () => updateCount(setupPassword, setupCount));
newPassword.addEventListener("input", () => updateCount(newPassword, newPasswordCount));
setupForm.addEventListener("submit", onSetup);
unlockForm.addEventListener("submit", onUnlock);
completeUnlockButton.addEventListener("click", onCompleteUnlock);
cancelUnlockButton.addEventListener("click", lockSettings);
addForm.addEventListener("submit", onAddTarget);
blockedList.addEventListener("click", onBlockListAction);
changePasswordForm.addEventListener("submit", onChangePassword);
lockButton.addEventListener("click", lockSettings);
window.addEventListener("pagehide", clearSession);

initialize();

async function initialize() {
  try {
    const state = await sendMessage({ type: "GET_PUBLIC_STATE" });
    showScreen(state.configured ? "locked" : "setup");
  } catch (error) {
    showScreen("locked");
    setMessage(unlockError, error.message);
  }
}

async function onSetup(event) {
  event.preventDefault();
  clearMessage(setupError);

  const password = setupPassword.value;
  const validation = validatePassword(password);
  if (!validation.valid) {
    setMessage(setupError, validation.message);
    return;
  }
  if (password !== setupConfirm.value) {
    setMessage(setupError, "Passwords do not match.");
    return;
  }

  await runWithButton(
    event.submitter,
    async () => {
      const response = await sendMessage({ type: "SETUP_PASSWORD", password });
      unlockToken = response.unlockToken;
      expiresAt = response.expiresAt;
      setupForm.reset();
      updateCount(setupPassword, setupCount);
      renderDashboard(response.dashboard);
      showScreen("dashboard");
      scheduleAutoLock();
    },
    setupError,
  );
}

async function onUnlock(event) {
  event.preventDefault();
  clearMessage(unlockError);

  const password = unlockPassword.value;
  if (!password) {
    setMessage(unlockError, "Enter your password.");
    return;
  }

  await runWithButton(
    event.submitter,
    async () => {
      const response = await sendMessage({ type: "AUTHENTICATE", password });
      unlockToken = response.unlockToken;
      readyAt = response.readyAt;
      expiresAt = response.expiresAt;
      unlockForm.reset();
      beginUnlockPause();
    },
    unlockError,
  );
}

function beginUnlockPause() {
  clearMessage(delayMessage);
  showScreen("delay");
  updateCountdown();
  clearInterval(countdownTimer);
  countdownTimer = setInterval(updateCountdown, 250);
}

function updateCountdown() {
  const remaining = Math.max(0, Math.ceil((readyAt - Date.now()) / 1000));
  unlockCountdown.textContent = String(remaining);
  completeUnlockButton.disabled = remaining > 0;

  if (remaining === 0) {
    clearInterval(countdownTimer);
    countdownTimer = undefined;
    completeUnlockButton.focus();
  }
}

async function onCompleteUnlock() {
  clearMessage(delayMessage);
  await runWithButton(
    completeUnlockButton,
    async () => {
      const response = await sendMessage({ type: "COMPLETE_UNLOCK", unlockToken });
      expiresAt = response.expiresAt;
      renderDashboard(response.dashboard);
      showScreen("dashboard");
      scheduleAutoLock();
      targetInput.focus();
    },
    delayMessage,
  );
}

async function onAddTarget(event) {
  event.preventDefault();
  clearMessage(addMessage);

  await runWithButton(
    event.submitter,
    async () => {
      const response = await sendMessage({
        type: "ADD_TARGET",
        unlockToken,
        target: targetInput.value,
      });
      targetInput.value = "";
      renderDashboard(response.dashboard);
      setMessage(addMessage, "Added to your block list.", true);
      targetInput.focus();
    },
    addMessage,
  );
}

async function onBlockListAction(event) {
  const button = event.target.closest("button[data-id]");
  if (!button) {
    return;
  }

  const isCancellation = button.dataset.action === "cancel";
  clearMessage(addMessage);
  await runWithButton(
    button,
    async () => {
      const response = await sendMessage({
        type: isCancellation ? "CANCEL_REMOVAL" : "SCHEDULE_REMOVAL",
        unlockToken,
        id: Number(button.dataset.id),
      });
      renderDashboard(response.dashboard);
      setMessage(
        addMessage,
        isCancellation
          ? "Removal cancelled. The website will stay blocked."
          : "Removal scheduled. The website will stay blocked for 24 hours.",
        true,
      );
    },
    addMessage,
  );
}

async function onChangePassword(event) {
  event.preventDefault();
  clearMessage(changePasswordMessage);

  const replacement = newPassword.value;
  const validation = validatePassword(replacement);
  if (!validation.valid) {
    setMessage(changePasswordMessage, validation.message);
    return;
  }
  if (replacement !== newPasswordConfirm.value) {
    setMessage(changePasswordMessage, "Passwords do not match.");
    return;
  }

  await runWithButton(
    event.submitter,
    async () => {
      const response = await sendMessage({
        type: "CHANGE_PASSWORD",
        unlockToken,
        newPassword: replacement,
      });
      changePasswordForm.reset();
      updateCount(newPassword, newPasswordCount);
      renderDashboard(response.dashboard);
      setMessage(changePasswordMessage, "Password updated.", true);
    },
    changePasswordMessage,
  );
}

function lockSettings() {
  const tokenToRevoke = unlockToken;
  clearSession();
  clearMessages();
  showScreen("locked");
  unlockPassword.focus();

  if (tokenToRevoke) {
    chrome.runtime.sendMessage({ type: "LOCK", unlockToken: tokenToRevoke }).catch(() => {});
  }
}

function clearSession() {
  unlockToken = "";
  readyAt = 0;
  expiresAt = 0;
  unlockPassword.value = "";
  clearInterval(countdownTimer);
  clearTimeout(autoLockTimer);
  countdownTimer = undefined;
  autoLockTimer = undefined;
}

function scheduleAutoLock() {
  clearTimeout(autoLockTimer);
  const remaining = Math.max(0, expiresAt - Date.now());
  autoLockTimer = setTimeout(lockSettings, remaining);
}

function showScreen(name) {
  for (const [screenName, element] of Object.entries(screens)) {
    element.classList.toggle("is-hidden", screenName !== name);
  }
  lockButton.classList.toggle("is-hidden", name !== "dashboard");
}

function renderDashboard(dashboard) {
  const { blockedItems, stats } = dashboard;
  blockedCount.textContent = String(blockedItems.length);
  emptyState.classList.toggle("is-hidden", blockedItems.length > 0);
  blockedList.replaceChildren(...blockedItems.map(createListItem));

  passwordEntries.textContent = String(stats.passwordEntries);
  successfulUnlocks.textContent = String(stats.successfulUnlocks);
  failedUnlocks.textContent = String(stats.failedUnlocks);
  lastUnlocked.textContent = stats.lastUnlockedAt
    ? `Last unlocked ${formatDate(stats.lastUnlockedAt)}`
    : "Never unlocked";
}

function createListItem(item) {
  const pendingRemoval = Boolean(item.removeAfter);
  const listItem = document.createElement("li");
  listItem.className = `blocked-item${pendingRemoval ? " is-pending" : ""}`;

  const main = document.createElement("div");
  main.className = "blocked-item-main";

  const badge = document.createElement("span");
  badge.className = "entry-badge";
  badge.textContent = pendingRemoval ? "COOLING OFF" : item.kind === "site" ? "SITE" : "PAGE";

  const copy = document.createElement("div");
  copy.className = "entry-copy";

  const label = document.createElement("span");
  label.className = "entry-label";
  label.textContent = item.label;
  label.title = item.label;
  copy.append(label);

  if (pendingRemoval) {
    const detail = document.createElement("small");
    detail.textContent = `Stays blocked until ${formatDate(item.removeAfter)}`;
    copy.append(detail);
  }

  const action = document.createElement("button");
  action.className = "remove-button";
  action.type = "button";
  action.dataset.id = String(item.id);
  action.dataset.action = pendingRemoval ? "cancel" : "schedule";
  action.textContent = pendingRemoval ? "Keep blocked" : "Remove";
  action.setAttribute(
    "aria-label",
    pendingRemoval ? `Cancel removal of ${item.label}` : `Schedule removal of ${item.label}`,
  );

  main.append(badge, copy);
  listItem.append(main, action);
  return listItem;
}

function updateCount(input, output) {
  const count = passwordCharacterCount(input.value);
  output.textContent = `${count} / ${PASSWORD_LENGTH}`;
  output.classList.toggle("is-complete", count === PASSWORD_LENGTH);
}

async function runWithButton(button, operation, messageElement) {
  button.disabled = true;
  try {
    await operation();
  } catch (error) {
    setMessage(messageElement, error.message);
    if (error.message.includes("locked") || error.message.includes("Unlock again")) {
      lockSettings();
    }
  } finally {
    if (button.isConnected) {
      button.disabled = false;
    }
  }
}

async function sendMessage(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) {
    throw new Error(response?.error || "Focus could not complete that action.");
  }
  return response;
}

function setMessage(element, message, success = false) {
  element.textContent = message;
  element.classList.toggle("is-success", success);
}

function clearMessage(element) {
  setMessage(element, "");
}

function clearMessages() {
  [setupError, unlockError, delayMessage, addMessage, changePasswordMessage].forEach(clearMessage);
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
