const statusTitle = document.querySelector("#status-title");
const statusDetail = document.querySelector("#status-detail");
const quickBlock = document.querySelector("#quick-block");
const openSettings = document.querySelector("#open-settings");
const popupMessage = document.querySelector("#popup-message");

let activeTab;
let activeHostname = "";
let configured = false;

openSettings.addEventListener("click", () => chrome.runtime.openOptionsPage());
quickBlock.addEventListener("click", onQuickBlock);

initialize();

async function initialize() {
  try {
    const [response, tabs] = await Promise.all([
      chrome.runtime.sendMessage({ type: "GET_PUBLIC_STATE" }),
      chrome.tabs.query({ active: true, currentWindow: true }),
    ]);

    if (!response?.ok) {
      throw new Error(response?.error);
    }

    configured = response.configured;
    activeTab = tabs[0];
    activeHostname = getBlockableHostname(activeTab?.url);

    if (!configured) {
      statusTitle.textContent = "Setup required";
      statusDetail.textContent = "Create your 32-character password.";
      quickBlock.textContent = "Set up Focus first";
      openSettings.textContent = "Set up Focus";
      return;
    }

    statusTitle.textContent = "Blocking is active";
    statusDetail.textContent = `${response.blockedCount} ${pluralize(response.blockedCount, "website")} protected.`;

    if (activeHostname) {
      quickBlock.disabled = false;
      quickBlock.textContent = `Block ${activeHostname}`;
    } else {
      quickBlock.textContent = "This page cannot be blocked";
    }
  } catch {
    statusTitle.textContent = "Status unavailable";
    statusDetail.textContent = "Open settings to reload Focus.";
    quickBlock.textContent = "Quick block unavailable";
  }
}

async function onQuickBlock() {
  if (!configured || !activeHostname) {
    return;
  }

  quickBlock.disabled = true;
  setMessage("");

  try {
    const response = await chrome.runtime.sendMessage({
      type: "QUICK_ADD_SITE",
      target: activeHostname,
    });
    if (!response?.ok) {
      throw new Error(response?.error || "Could not block this website.");
    }

    quickBlock.textContent = response.alreadyBlocked ? "Already blocked" : "Blocked";
    statusDetail.textContent = `${response.blockedCount} ${pluralize(response.blockedCount, "website")} protected.`;
    setMessage(
      response.alreadyBlocked ? "This website is already protected." : "Blocked. Returning you to Focus…",
      true,
    );

    if (!response.alreadyBlocked && Number.isInteger(activeTab?.id)) {
      setTimeout(() => chrome.tabs.reload(activeTab.id), 350);
    }
  } catch (error) {
    quickBlock.disabled = false;
    quickBlock.textContent = `Block ${activeHostname}`;
    setMessage(error.message);
  }
}

function getBlockableHostname(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.hostname : "";
  } catch {
    return "";
  }
}

function setMessage(message, success = false) {
  popupMessage.textContent = message;
  popupMessage.classList.toggle("is-success", success);
}

function pluralize(count, noun) {
  return count === 1 ? noun : `${noun}s`;
}
