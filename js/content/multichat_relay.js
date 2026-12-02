/* multichat_relay.js - lightweight YouTube live_chat Route C relay for extension-viewer (read-only, zero extra permissions). */
(function () {
  "use strict";
  if (!location.pathname.startsWith("/live_chat")) return;
  if (typeof chrome === "undefined" || !chrome.storage || !chrome.runtime) return;

  const WATCH_KEY = "sm_viewer_yt_watch";
  const FRESH_MS = 30000;
  const videoId = new URLSearchParams(location.search).get("v") || "";
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return;

  const seen = new Set();
  let active = false;
  let observer = null;

  function isWatched(watch) {
    if (!watch || !Number.isFinite(watch.at) || Date.now() - watch.at > FRESH_MS) return false;
    return Array.isArray(watch.videoIds) && watch.videoIds.includes(videoId);
  }

  function extractNode(node) {
    if (!node || node.nodeType !== 1) return null;
    const tag = node.tagName ? node.tagName.toLowerCase() : "";
    if (
      tag !== "yt-live-chat-text-message-renderer" &&
      tag !== "yt-live-chat-paid-message-renderer" &&
      tag !== "yt-live-chat-membership-item-renderer"
    ) {
      return null;
    }
    const id = node.id || "";
    if (id && seen.has(id)) return null;
    if (id) {
      seen.add(id);
      if (seen.size > 4000) seen.clear();
    }
    const authorEl = node.querySelector("#author-name");
    const msgEl = node.querySelector("#message");
    const amtEl = node.querySelector("#purchase-amount, #purchase-amount-chip");
    const authorName = authorEl ? authorEl.textContent.trim() : "";
    const text = msgEl ? msgEl.textContent.trim() : "";
    if (!authorName && !text) return null;
    return {
      id: id || `${videoId}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
      platform: "youtube",
      videoId,
      authorName,
      message: text,
      amountText: amtEl ? amtEl.textContent.trim() : "",
      isPaid: tag !== "yt-live-chat-text-message-renderer",
      ts: Date.now(),
    };
  }

  function sendBatch(list) {
    if (!list.length) return;
    try {
      chrome.runtime.sendMessage({ type: "SM_VIEWER_YT_MESSAGES", videoId, messages: list }, () => void chrome.runtime.lastError);
    } catch {
      /* ignore */
    }
  }

  function startObserver() {
    if (observer) return;
    try {
      chrome.runtime.sendMessage({ type: "SM_VIEWER_YT_READY", videoId }, () => void chrome.runtime.lastError);
    } catch {
      /* ignore */
    }
    const container = document.querySelector("#items.yt-live-chat-item-list-renderer") || document.body;
    observer = new MutationObserver((mutations) => {
      if (!active) return;
      const batch = [];
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          const item = extractNode(node);
          if (item) batch.push(item);
        }
      }
      sendBatch(batch);
    });
    observer.observe(container, { childList: true, subtree: true });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  function check() {
    try {
      chrome.storage.local.get(WATCH_KEY, (res) => {
        if (chrome.runtime.lastError) return;
        const on = isWatched(res && res[WATCH_KEY]);
        active = on;
        if (on) startObserver();
        else stopObserver();
      });
    } catch {
      /* ignore */
    }
  }

  check();
  setInterval(check, 5000);
})();
