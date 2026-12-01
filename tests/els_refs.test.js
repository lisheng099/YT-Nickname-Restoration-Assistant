// 每個頁面的 `const els = { ... }` 只能用到有定義的鍵，且 getElementById 的 id 要真的在同目錄的 HTML 裡。
// 拿掉元素時漏改的 els.xxx 會在執行時變成 undefined（例：1.4.6 拿掉匯入視窗後，isBusy() 的 els.modal 讓
// 觀眾資料頁每 15 秒拋出 "Cannot read properties of undefined (reading 'classList')"）。
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// 在 StreamMemo 裡同時檢查兩個擴充；在 YT 鏡像 repo（只有觀眾版）則檢查自己的 pages/
const ROOT = path.resolve(__dirname, "../..");
const MONO_DIRS = ["extension-viewer/pages", "extension/pages"].map((d) => path.join(ROOT, d));
const PAGE_DIRS = fs.existsSync(MONO_DIRS[0]) ? MONO_DIRS : [path.resolve(__dirname, "../pages")];

function pageScripts() {
  const out = [];
  for (const base of PAGE_DIRS) {
    if (!fs.existsSync(base)) continue;
    for (const dir of fs.readdirSync(base)) {
      const full = path.join(base, dir);
      if (!fs.statSync(full).isDirectory()) continue;
      for (const f of fs.readdirSync(full)) if (f.endsWith(".js")) out.push(path.join(full, f));
    }
  }
  return out;
}

test("頁面的 els.xxx 都有定義，對應的 id 都在 HTML 裡", () => {
  let checked = 0;
  for (const file of pageScripts()) {
    const src = fs.readFileSync(file, "utf8");
    const m = src.match(/const els = \{([\s\S]*?)\n\};/);
    if (!m) continue;
    checked++;
    const rel = path.relative(ROOT, file);
    const keys = new Set([...m[1].matchAll(/^\s*(\w+)\s*:/gm)].map((x) => x[1]));
    const used = new Set([...src.matchAll(/\bels\.(\w+)/g)].map((x) => x[1]));
    const missing = [...used].filter((k) => !keys.has(k));
    assert.deepEqual(missing, [], `${rel} 用到未定義的 els 鍵`);

    const dir = path.dirname(file);
    const html = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(".html"))
      .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
      .join("\n");
    const ids = [...m[1].matchAll(/getElementById\("([^"]+)"\)/g)].map((x) => x[1]);
    const absent = ids.filter((id) => !html.includes(`id="${id}"`));
    assert.deepEqual(absent, [], `${rel} 的 els 指向 HTML 裡沒有的 id`);
  }
  assert.ok(checked > 0, "至少檢查到一個頁面");
});
