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
const categoryGrid = document.querySelector("#category-grid");
const categoryMessage = document.querySelector("#category-message");
const popularGrid = document.querySelector("#popular-grid");
const popularMessage = document.querySelector("#popular-message");

const CATEGORIES = [
  {
    id: "social",
    name: "Social",
    icon: "\u{1F4AC}",
    domains: ["facebook.com", "instagram.com", "x.com", "tiktok.com", "reddit.com", "linkedin.com", "discord.com", "snapchat.com"],
  },
  {
    id: "video",
    name: "Video & streaming",
    icon: "\u25B6\uFE0F",
    domains: ["youtube.com", "netflix.com", "twitch.tv", "disneyplus.com", "hulu.com", "primevideo.com"],
  },
  {
    id: "news",
    name: "News",
    icon: "\u{1F4F0}",
    domains: ["cnn.com", "bbc.com", "nytimes.com", "theguardian.com", "news.com.au", "buzzfeed.com"],
  },
  {
    id: "sports",
    name: "Sports",
    icon: "\u{1F3C0}",
    domains: ["espn.com", "nba.com", "nfl.com", "mlb.com", "skysports.com", "foxsports.com"],
  },
  {
    id: "gaming",
    name: "Gaming",
    icon: "\u{1F3AE}",
    domains: ["steampowered.com", "epicgames.com", "roblox.com", "ign.com", "gamespot.com", "twitch.tv"],
  },
  {
    id: "shopping",
    name: "Shopping",
    icon: "\u{1F6CD}\uFE0F",
    domains: ["amazon.com", "ebay.com", "temu.com", "aliexpress.com", "etsy.com", "shein.com"],
  },
  {
    id: "adult",
    name: "Adult",
    icon: "\u{1F51E}",
    domains: ["pornhub.com", "xvideos.com", "xnxx.com", "redtube.com", "onlyfans.com"],
  },
];

const POPULAR_SITES = [
  "youtube.com",
  "netflix.com",
  "facebook.com",
  "instagram.com",
  "x.com",
  "reddit.com",
  "tiktok.com",
  "amazon.com",
  "buzzfeed.com",
  "pinterest.com",
];

let unlockToken = "";
let readyAt = 0;
let expiresAt = 0;
let countdownTimer;
let autoLockTimer;
let blockedDomains = new Set();

setupPassword.addEventListener("input", () => updateCount(setupPassword, setupCount));
newPassword.addEventListener("input", () => updateCount(newPassword, newPasswordCount));
setupForm.addEventListener("submit", onSetup);
unlockForm.addEventListener("submit", onUnlock);
completeUnlockButton.addEventListener("click", onCompleteUnlock);
cancelUnlockButton.addEventListener("click", lockSettings);
addForm.addEventListener("submit", onAddTarget);
blockedList.addEventListener("click", onBlockListAction);
categoryGrid.addEventListener("click", onCategoryAction);
popularGrid.addEventListener("click", onPopularAction);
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

async function onCategoryAction(event) {
  const button = event.target.closest("button[data-category]");
  if (!button || button.classList.contains("is-blocked")) {
    return;
  }
  const category = CATEGORIES.find((item) => item.id === button.dataset.category);
  if (!category) {
    return;
  }

  clearMessage(categoryMessage);
  await runWithButton(
    button,
    async () => {
      const targets = category.domains.filter((domain) => !blockedDomains.has(domain));
      const response = await addTargetBundle(targets);
      renderDashboard(response.dashboard);
      const detail = response.addedCount === 1 ? "website" : "websites";
      setMessage(categoryMessage, `${response.addedCount} ${detail} added from ${category.name}.`, true);
    },
    categoryMessage,
  );
}

async function onPopularAction(event) {
  const button = event.target.closest("button[data-domain]");
  if (!button || button.classList.contains("is-blocked")) {
    return;
  }

  clearMessage(popularMessage);
  await runWithButton(
    button,
    async () => {
      const response = await sendMessage({
        type: "ADD_TARGET",
        unlockToken,
        target: button.dataset.domain,
      });
      renderDashboard(response.dashboard);
      setMessage(popularMessage, `${button.dataset.domain} added to your block list.`, true);
    },
    popularMessage,
  );
}

async function addTargetBundle(targets) {
  try {
    return await sendMessage({ type: "ADD_TARGETS", unlockToken, targets });
  } catch (error) {
    if (error.message !== "Unknown request.") {
      throw error;
    }

    let dashboard;
    for (const target of targets) {
      const response = await sendMessage({ type: "ADD_TARGET", unlockToken, target });
      dashboard = response.dashboard;
    }
    return { dashboard, addedCount: targets.length };
  }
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
  renderDiscoveries(blockedItems);

  passwordEntries.textContent = String(stats.passwordEntries);
  successfulUnlocks.textContent = String(stats.successfulUnlocks);
  failedUnlocks.textContent = String(stats.failedUnlocks);
  lastUnlocked.textContent = stats.lastUnlockedAt
    ? `Last unlocked ${formatDate(stats.lastUnlockedAt)}`
    : "Never unlocked";
}

function renderDiscoveries(blockedItems) {
  blockedDomains = new Set(
    blockedItems.filter((item) => item.kind === "site" && !item.removeAfter).map((item) => item.value),
  );
  categoryGrid.replaceChildren(
    ...CATEGORIES.map((category) => createCategoryCard(category, blockedDomains)),
  );
  popularGrid.replaceChildren(
    ...POPULAR_SITES.map((domain) => createPopularCard(domain, blockedDomains.has(domain))),
  );
}

function createCategoryCard(category, blockedDomains) {
  const blockedCountForCategory = category.domains.filter((domain) => blockedDomains.has(domain)).length;
  const isBlocked = blockedCountForCategory === category.domains.length;
  const card = document.createElement("article");
  card.className = "category-card";

  const icon = document.createElement("span");
  icon.className = "category-icon";
  icon.textContent = category.icon;
  icon.setAttribute("aria-hidden", "true");

  const copy = document.createElement("div");
  copy.className = "category-copy";
  const name = document.createElement("strong");
  name.textContent = category.name;
  const detail = document.createElement("small");
  detail.textContent = isBlocked
    ? "All included sites blocked"
    : `${blockedCountForCategory} of ${category.domains.length} blocked`;
  copy.append(name, detail);

  const button = createQuickAddButton(isBlocked, `Block ${category.name} websites`);
  button.dataset.category = category.id;
  card.append(icon, copy, button);
  return card;
}

function createPopularCard(domain, isBlocked) {
  const card = document.createElement("article");
  card.className = "popular-card";
  const copy = document.createElement("div");
  copy.className = "popular-copy";
  const name = document.createElement("strong");
  name.textContent = domain;
  copy.append(name);

  const button = createQuickAddButton(isBlocked, `Block ${domain}`);
  button.dataset.domain = domain;
  card.append(createFavicon(domain), copy, button);
  return card;
}

function createQuickAddButton(isBlocked, label) {
  const button = document.createElement("button");
  button.className = `quick-add-button${isBlocked ? " is-blocked" : ""}`;
  button.type = "button";
  button.textContent = isBlocked ? "\u2713" : "+";
  button.setAttribute("aria-label", isBlocked ? `${label.replace("Block ", "")} already blocked` : label);
  button.disabled = isBlocked;
  return button;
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

  main.append(createFavicon(domainFromItem(item)), badge, copy);
  listItem.append(main, action);
  return listItem;
}

function domainFromItem(item) {
  if (item.kind === "site") {
    return item.value;
  }
  try {
    return new URL(item.value).hostname;
  } catch {
    return item.label;
  }
}

function createFavicon(domain) {
  const wrapper = document.createElement("span");
  wrapper.className = "site-favicon-wrap";
  const image = document.createElement("img");
  image.className = "site-favicon";
  image.alt = "";
  image.src = faviconUrl(domain);
  image.addEventListener("error", () => image.classList.add("is-missing"), { once: true });
  wrapper.append(image);
  return wrapper;
}

function faviconUrl(domain) {
  const url = new URL(chrome.runtime.getURL("/_favicon/"));
  url.searchParams.set("pageUrl", `https://${domain}`);
  url.searchParams.set("size", "32");
  return url.toString();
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
  [setupError, unlockError, delayMessage, addMessage, categoryMessage, popularMessage, changePasswordMessage].forEach(clearMessage);
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
