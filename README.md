# Focus

Focus is a lean, password-protected website blocker for Chromium browsers. It uses Manifest V3 and Chrome's declarative network rules, so the same unpacked extension works in Google Chrome and Brave.

## What it does

- Blocks an entire site when you enter a domain such as `youtube.com`.
- Blocks one exact page when you enter a full URL containing a path.
- Blocks the current website in one click from the toolbar without opening settings.
- Protects all block-list changes with a password that must be exactly 32 characters.
- Adds a fixed 30-second pause after a correct password, followed by a deliberate confirmation.
- Keeps removal requests blocked for a 24-hour cooling-off period; you can cancel the removal at any time.
- Relocks settings after 10 minutes, when the page closes, or when you select **Lock now**.
- Counts every password entry, successful unlock, and failed entry, and records the most recent successful unlock.
- Stores only a salted PBKDF2-SHA-256 password hash; the plain-text password is never saved.

## Install in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Select **Load unpacked**.
4. Choose this project folder (the folder containing `manifest.json`).
5. Pin **Focus** from the extensions menu if you want quick access.

## Install in Brave

1. Open `brave://extensions`.
2. Turn on **Developer mode**.
3. Select **Load unpacked**.
4. Choose this project folder.

## Use

1. Open Focus and select **Set up Focus**.
2. Create and confirm an exactly 32-character password.
3. Add domains or exact page URLs to the block list.
4. Close settings or select **Lock now**. Blocking remains active while settings are locked.

For a faster one-way action, open the Focus toolbar popup while viewing a distracting website and select **Block _domain_**. The current page reloads into the Focus blocked screen.

Unlocking intentionally takes 30 seconds even after the correct password. Removing an entry schedules it for 24 hours later and leaves the blocking rule active during that time. Select **Keep blocked** to cancel a pending removal.

The extension requests access to all websites because redirecting any user-selected URL to the local blocked page requires host access. The `activeTab` permission lets the popup identify only the page on which you invoke Focus, and `alarms` completes delayed removals reliably. Focus does not inject content scripts, read page content, or send data to a server.

## Development

No build step or runtime dependency is required.

```powershell
npm test
npm run check
```

Regenerate the checked-in icons after changing their design:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/generate-icons.ps1
```

After editing the extension, return to the browser's extensions page and select **Reload** on the Focus card.

## Security boundary

The password prevents casual changes through the Focus interface. Like any locally installed browser extension, it cannot stop someone with access to the browser profile from disabling or uninstalling the extension, clearing its storage, or modifying unpacked source files. Device or browser-management policies are needed for tamper-resistant enforcement.
