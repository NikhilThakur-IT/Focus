import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

test("manifest is valid Manifest V3 and references existing local files", async () => {
  const manifest = JSON.parse(await readFile(resolve(root, "manifest.json"), "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes("activeTab"));
  assert.ok(manifest.permissions.includes("alarms"));
  assert.ok(manifest.permissions.includes("declarativeNetRequest"));
  assert.ok(manifest.permissions.includes("favicon"));
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(manifest.host_permissions.includes("<all_urls>"));

  const files = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_page,
    ...Object.values(manifest.icons),
  ];

  await Promise.all(files.map((file) => access(resolve(root, file))));
});

test("each UI script references elements that exist in its page", async () => {
  const pairs = [
    ["src/options.js", "src/options.html"],
    ["src/popup.js", "src/popup.html"],
    ["src/blocked.js", "src/blocked.html"],
  ];

  for (const [scriptPath, pagePath] of pairs) {
    const [script, page] = await Promise.all([
      readFile(resolve(root, scriptPath), "utf8"),
      readFile(resolve(root, pagePath), "utf8"),
    ]);
    const ids = [...script.matchAll(/document\.querySelector\("#([^"]+)"\)/g)].map(
      (match) => match[1],
    );

    for (const id of ids) {
      assert.match(page, new RegExp(`id=["']${id}["']`), `${scriptPath} expects #${id}`);
    }
  }
});
