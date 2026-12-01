// Locale_Guard: every key of locales.js has a non-empty value in all five UI languages, with the same {placeholders}.
// A missing translation would otherwise fall back silently (current language -> en -> zh-TW -> key).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const LANGS = ["zh-TW", "zh-CN", "en", "ja", "ko"];
// Keys that are intentionally empty in every language, with the reason.
const EMPTY_OK = new Set([
  "uc_state_idle", // the idle state of the unified chat shows no label
]);

function loadLocales() {
  const src = fs.readFileSync(path.join(__dirname, "..", "js", "shared", "locales.js"), "utf8");
  return vm.runInContext(src + "\n;I18nLocales", vm.createContext({}));
}
const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

test("every locale key exists and is non-empty in all five languages", () => {
  const L = loadLocales();
  const keys = new Set(LANGS.flatMap((lang) => Object.keys(L[lang] || {})));
  const problems = [];
  for (const k of keys) {
    for (const lang of LANGS) {
      const v = (L[lang] || {})[k];
      if (typeof v !== "string") problems.push(`${lang} missing ${k}`);
      else if (!v.trim() && !EMPTY_OK.has(k)) problems.push(`${lang} empty ${k}`);
    }
  }
  assert.deepEqual(problems, []);
});

test("placeholders are the same in every language", () => {
  const L = loadLocales();
  const problems = [];
  for (const k of Object.keys(L["zh-TW"])) {
    const want = placeholders(L["zh-TW"][k]);
    for (const lang of LANGS.slice(1)) {
      const v = (L[lang] || {})[k];
      if (typeof v === "string" && placeholders(v) !== want) problems.push(`${lang} ${k}: {${placeholders(v)}} vs zh-TW {${want}}`);
    }
  }
  assert.deepEqual(problems, []);
});
