export const PASSWORD_LENGTH = 32;
export const MAX_BLOCKED_ITEMS = 1000;
export const UNLOCK_DELAY_MS = 30_000;
export const UNLOCK_SESSION_MS = 10 * 60_000;
export const REMOVAL_DELAY_MS = 24 * 60 * 60_000;

const HTTP_PROTOCOLS = new Set(["http:", "https:"]);

export function passwordCharacterCount(password) {
  return Array.from(password ?? "").length;
}

export function validatePassword(password) {
  if (typeof password !== "string") {
    return { valid: false, message: "Password must be text." };
  }

  const count = passwordCharacterCount(password);
  if (count !== PASSWORD_LENGTH) {
    return {
      valid: false,
      message: `Password must be exactly ${PASSWORD_LENGTH} characters (${count}/${PASSWORD_LENGTH}).`,
    };
  }

  return { valid: true, message: "" };
}

export function normalizeTarget(rawInput) {
  if (typeof rawInput !== "string") {
    throw new Error("Enter a website or URL.");
  }

  const input = rawInput.trim();
  if (!input) {
    throw new Error("Enter a website or URL.");
  }
  if (input.length > 2048) {
    throw new Error("That URL is too long.");
  }
  if (/\s/.test(input)) {
    throw new Error("URLs cannot contain spaces.");
  }

  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(input);
  let url;

  try {
    url = new URL(hasScheme ? input : `https://${input}`);
  } catch {
    throw new Error("Enter a valid website, such as youtube.com.");
  }

  if (!HTTP_PROTOCOLS.has(url.protocol)) {
    throw new Error("Only http and https websites can be blocked.");
  }
  if (url.username || url.password) {
    throw new Error("URLs containing a username or password are not supported.");
  }
  if (!url.hostname) {
    throw new Error("Enter a valid website hostname.");
  }

  url.hash = "";

  const isWholeSite = url.pathname === "/" && !url.search;
  if (isWholeSite) {
    const hostname = url.hostname.toLowerCase();
    return {
      kind: "site",
      value: hostname,
      label: hostname,
      key: `site:${hostname}`,
    };
  }

  const canonicalUrl = url.href;
  return {
    kind: "url",
    value: canonicalUrl,
    label: canonicalUrl,
    key: `url:${canonicalUrl}`,
  };
}

export function createRedirectRule(item) {
  if (!Number.isInteger(item?.id) || item.id < 1) {
    throw new Error("A valid rule ID is required.");
  }

  const condition = {
    resourceTypes: ["main_frame"],
  };

  if (item.kind === "site") {
    condition.urlFilter = `||${item.value}^`;
  } else if (item.kind === "url") {
    condition.regexFilter = `^${escapeRegex(item.value)}$`;
  } else {
    throw new Error("Unknown block-list entry type.");
  }

  return {
    id: item.id,
    priority: 1,
    action: {
      type: "redirect",
      redirect: { extensionPath: "/src/blocked.html" },
    },
    condition,
  };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
