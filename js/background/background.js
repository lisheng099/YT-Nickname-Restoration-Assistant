// ===========================================================
// background.js - 核心服務
// 查詢順序：本機快取 -> 本機向 YouTube 查詢
// ===========================================================

try {
  importScripts(
    "../shared/config.js",
    "../shared/locales.js",
    "../shared/i18n.js",
    "../shared/utils.js",
    "../libs/idb-keyval.js",
    "yt_parser.js",
    "bg_cache.js",
    "bg_fetcher.js",
    "../shared/notes_core.js",
    "bg_notes.js"
  );
} catch (e) {
  console.error("[Background] Script Import Error:", e);
}

// 版本更新時重置保險絲
chrome.runtime.onInstalled.addListener((details) => {
  // first install: open the user guide so a new user sees what to do first (not on updates or reloads)
  if (details.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("pages/hub/hub.html#manual") }).catch(() => {});
  }
  if (details.reason === "update") {
    const { FUSE_FE_KEY, FUSE_BE_KEY } = AppConfig;
    const resetState = { status: "NORMAL", reason: null, timestamp: Date.now() };
    chrome.storage.local.set({ [FUSE_FE_KEY]: resetState, [FUSE_BE_KEY]: resetState });
  }
});

// 會清除、覆寫或列出全部資料的訊息只接受擴充自己的頁面 (後台、設定、彈出視窗)；
// YouTube 頁面上的 content script 用不到這些，多一層保護
const PAGE_ONLY_MESSAGES = new Set([
  "CACHE_CLEAR",
  "CACHE_CLEAR_MEM",
  "NOTES_CLEAR",
  "NOTES_LIST",
  "NOTES_DELETE",
  "NOTES_IMPORT",
  "NOTES_PROFILE_SWITCH",
  "NOTES_PROFILE_RENAME",
  "NOTES_PROFILE_ADD",
]);

function fromExtensionPage(sender) {
  return !!sender && typeof sender.url === "string" && sender.url.startsWith(chrome.runtime.getURL(""));
}

// 非同步處理出錯時也一定回覆，呼叫端才不會只收到「message port closed」
function answer(promise, sendResponse, onError) {
  promise.then(sendResponse, (e) => {
    console.warn("[Background]", e);
    sendResponse(onError((e && e.message) || "error"));
  });
  return true;
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || typeof request.type !== "string") return false;
  if (PAGE_ONLY_MESSAGES.has(request.type) && !fromExtensionPage(sender)) {
    sendResponse({ success: false, ok: false, error: "forbidden" });
    return false;
  }

  if (request.type === "CACHE_GET") {
    return answer(lookupCache(request.handle), sendResponse, () => null);
  }

  if (request.type === "CACHE_CLEAR") {
    return answer(BgCache.clear().then(() => ({ success: true })), sendResponse, (error) => ({ success: false, error }));
  }

  if (request.type === "GET_CACHE_COUNT") {
    return answer(BgCache.getCount().then((count) => ({ count })), sendResponse, () => ({ count: 0 }));
  }

  if (request.type === "CACHE_INVALIDATE") {
    BgCache.invalidateMemory(request.handles);
    sendResponse({ success: true });
    return false;
  }

  if (request.type === "CACHE_CLEAR_MEM") {
    BgCache.memoryCache.clear();
    BgCache.pendingWrites.clear();
    if (BgCache.saveTimer) {
      clearTimeout(BgCache.saveTimer);
      BgCache.saveTimer = null;
    }
    sendResponse({ success: true });
    return false;
  }

  if (request.type === "NOTES_LOOKUP") {
    return answer(BgNotes.lookup(request.ids), sendResponse, (error) => ({ success: false, error }));
  }

  if (request.type === "NOTES_SAVE") {
    return answer(BgNotes.save(request.identity, request.patch), sendResponse, (error) => ({ success: false, error }));
  }

  if (request.type === "NOTES_COUNT") {
    return answer(BgNotes.getCount().then((count) => ({ count })), sendResponse, () => ({ count: 0 }));
  }

  if (request.type === "NOTES_CLEAR") {
    return answer(BgNotes.clear().then(() => ({ success: true })), sendResponse, (error) => ({ success: false, error }));
  }

  if (request.type === "NOTES_LIST") {
    return answer(BgNotes.getAll().then((records) => ({ records })), sendResponse, (error) => ({ records: [], error }));
  }

  if (request.type === "NOTES_DELETE") {
    return answer(BgNotes.remove(request.key), sendResponse, (error) => ({ success: false, error }));
  }

  if (request.type === "OPEN_MANAGER") {
    // 聊天室編輯視窗的「在觀眾資料頁查看」：開啟後台並帶入搜尋字
    const q = typeof request.query === "string" ? request.query.slice(0, 80) : "";
    const url = chrome.runtime.getURL("pages/manager/manager.html") + (q ? `?q=${encodeURIComponent(q)}` : "");
    chrome.tabs.create({ url });
    sendResponse({ success: true });
    return false;
  }

  if (request.type === "NOTES_IMPORT") {
    return answer(BgNotes.importRecords(request.records), sendResponse, (error) => ({ success: false, error }));
  }

  if (request.type === "NOTES_PROFILES_GET") {
    return answer(BgNotes.getProfiles().then((res) => ({ ok: true, ...res })), sendResponse, (error) => ({ ok: false, error }));
  }

  if (request.type === "NOTES_PROFILE_SWITCH") {
    BgNotes.switchProfile(request.profileId).then(
      (res) => sendResponse({ ok: true, ...res }),
      (e) => sendResponse({ ok: false, error: (e && e.message) || "error" })
    );
    return true;
  }

  if (request.type === "NOTES_PROFILE_RENAME") {
    BgNotes.renameProfile(request.profileId, request.name).then(
      (res) => sendResponse({ ok: true, ...res }),
      (e) => sendResponse({ ok: false, error: (e && e.message) || "error" })
    );
    return true;
  }

  if (request.type === "NOTES_PROFILE_ADD") {
    BgNotes.addProfile(request.name).then(
      (res) => sendResponse({ ok: true, ...res }),
      (e) => sendResponse({ ok: false, error: (e && e.message) || "error" })
    );
    return true;
  }

  if (request.type === "RESOLVE_CHANNEL_INFO") {
    const tabId = sender.tab ? sender.tab.id : null;
    return answer(handleResolveChannelInfo(request.handle, request.ttlMs, tabId, request), sendResponse, (error) => ({ success: false, error }));
  }

  if (request.type === "FETCH_CHANNEL_INFO") {
    const tabId = sender.tab ? sender.tab.id : null;
    return answer(resolveChannelInfo(request.handle, request.priority, request.refresh, tabId), sendResponse, (error) => ({ success: false, error }));
  }

  if (request.type === "RESET_BURST_QUOTA") {
    if (sender.tab) BgFetcher.resetQuota(sender.tab.id);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  BgFetcher.cleanupTab(tabId);
});

// 本機快取未命中時，直接由本機向 YouTube 查詢 (結果只寫入本機快取)
async function resolveChannelInfo(handle, priority, refresh, tabId) {
  return BgFetcher.fetch(handle, priority, refresh, tabId);
}

async function lookupCache(handle) {
  if (!handle) return null;

  const normKey =
    typeof BgCache.normalizeKey === "function"
      ? BgCache.normalizeKey(handle)
      : String(handle).trim().toLowerCase();
  if (BgCache.memoryCache.has(normKey)) {
    const data = BgCache.memoryCache.get(normKey);
    BgCache.memoryCache.delete(normKey);
    BgCache.memoryCache.set(normKey, data);
    return data;
  }
  if (BgCache.pendingWrites && BgCache.pendingWrites.has(normKey)) {
    return BgCache.pendingWrites.get(normKey);
  }

  const runningTask = BgFetcher.getRunningTask(handle);
  if (runningTask) {
    const result = await runningTask;
    if (result && result.success) {
      return { name: result.nameRaw, subs: result.subs, ts: Date.now() };
    }
    return null;
  }

  return (await BgCache.get(handle)) || null;
}

// options.cacheOnly: 只查快取，未命中回傳 { miss: true } (頁面端再依畫面位置決定何時抓取)
// options.priority: 網路抓取的優先級，頁面上的名稱用 "normal" (先進先出)，未指定時為 "high"
async function handleResolveChannelInfo(handle, ttlMs, tabId, options = {}) {
  if (!handle) return { success: false };
  const cached = await lookupCache(handle);
  if (cached && cached.name) {
    const ts = cached.ts || 0;
    const isExpired = typeof ttlMs === "number" && ttlMs > 0 ? Date.now() - ts > ttlMs : false;
    return {
      success: true,
      fromCache: true,
      name: cached.name,
      subs: cached.subs || 0,
      ts,
      isExpired,
    };
  }
  if (options.cacheOnly) return { success: false, miss: true };
  if (BgFetcher.fuseBackend.status === "TRIPPED") {
    return { success: false, error: "Fuse Tripped" };
  }
  const priority = options.priority === "normal" ? "normal" : "high";
  const fetched = await resolveChannelInfo(handle, priority, false, tabId);
  if (fetched && fetched.success) {
    return {
      success: true,
      fromCache: false,
      nameRaw: fetched.nameRaw,
      subs: fetched.subs || 0,
      ts: Date.now(),
      isExpired: false,
    };
  }
  return { success: false, error: (fetched && fetched.error) || "Not resolved" };
}

BgCache.init();
