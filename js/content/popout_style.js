// ===========================================================
// popout_style.js - OBS 基礎擷取模式（指定彈出聊天室樣式模擬）
// 用途：僅針對使用者指定的 YouTube 彈出聊天室視窗，套用綠幕背景或橫向排版，
//      供 OBS 視窗擷取 + 色度去背使用；不影響一般觀看頁與其他視窗。
// ===========================================================

(function (globalScope) {
  const STYLE_ID = "yt-realname-popout-style";
  const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  const ALLOWED_HOSTS = new Set(["www.youtube.com", "studio.youtube.com", "youtube.com", "m.youtube.com", "youtu.be"]);

  /**
   * Parse user input (popout chat URL, watch URL, or 11-char video ID) into a match target.
   * Returns null when empty or invalid so we never accidentally style unrelated windows.
   */
  function parsePopoutTarget(raw) {
    const text = String(raw || "").trim();
    if (!text) return null;
    if (VIDEO_ID_RE.test(text)) {
      return { type: "videoId", videoId: text };
    }
    let url;
    try {
      url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
      return null;
    }
    if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) return null;

    const vParam = url.searchParams.get("v");
    if (vParam && VIDEO_ID_RE.test(vParam)) {
      return { type: "videoId", videoId: vParam };
    }
    if (url.hostname.toLowerCase() === "youtu.be") {
      const seg = url.pathname.replace(/^\/+/, "").split("/")[0];
      if (seg && VIDEO_ID_RE.test(seg)) return { type: "videoId", videoId: seg };
      return null;
    }
    const liveMatch = url.pathname.match(/^\/live\/([A-Za-z0-9_-]{11})(?:\/|$)/);
    if (liveMatch) {
      return { type: "videoId", videoId: liveMatch[1] };
    }
    if (url.pathname.startsWith("/live_chat")) {
      return { type: "exact", normalizedUrl: `${url.origin}${url.pathname}${url.search}` };
    }
    return null;
  }

  /**
   * Check whether the current window location is a YouTube popout chat matching targetRaw.
   * Embedded chat iframes on watch pages are never matched.
   */
  function matchesPopoutLocation(href, targetRaw, opts) {
    const target = parsePopoutTarget(targetRaw);
    if (!target) return false;
    let url;
    try {
      url = new URL(String(href || ""));
    } catch {
      return false;
    }
    const host = url.hostname.toLowerCase();
    if (host !== "www.youtube.com" && host !== "studio.youtube.com") return false;
    if (!url.pathname.startsWith("/live_chat")) return false;

    const isTopWindow = Boolean(opts && opts.isTopWindow);
    const isPopout = url.searchParams.get("is_popout") === "1" || isTopWindow;
    if (!isPopout) return false;

    if (target.type === "videoId") {
      return url.searchParams.get("v") === target.videoId;
    }
    return `${url.origin}${url.pathname}${url.search}` === target.normalizedUrl;
  }

  /** Build scoped CSS for green screen chroma-key and/or horizontal chat layout. */
  function buildPopoutCss(cfg) {
    const greenScreen = Boolean(cfg && cfg.greenScreen);
    const horizontal = Boolean(cfg && cfg.horizontal);
    const transparentBubbles = Boolean(cfg && cfg.transparentBubbles);
    const disableNotePopup = Boolean(cfg && cfg.disableNotePopup);
    if (!greenScreen && !horizontal && !disableNotePopup) return "";

    const parts = [
      /* Hide YouTube chat chrome, welcome/system notices, action buttons, input box, banners, ticker, and scrollbars */
      `yt-live-chat-header-renderer,
      yt-live-chat-message-input-renderer,
      yt-live-chat-viewer-engagement-message-renderer,
      yt-live-chat-mode-change-message-renderer,
      yt-live-chat-restricted-participation-renderer,
      yt-live-chat-banner-manager,
      yt-live-chat-docked-message-renderer,
      yt-live-chat-docked-message,
      yt-live-chat-ticker-renderer,
      ytd-engagement-panel-section-list-renderer,
      #input-panel,
      #panel-pages,
      #separator,
      #ticker,
      #docked-messages,
      #show-more,
      #reaction-control-panel-overlay,
      #inline-toast-container,
      #overlay-toast-container,
      yt-live-chat-text-message-renderer #menu,
      yt-live-chat-text-message-renderer #inline-action-button-container,
      yt-live-chat-text-message-renderer #timestamp {
        display: none !important;
      }
      html, body,
      yt-live-chat-app,
      yt-live-chat-renderer,
      #contents,
      #content-pages,
      #chat-messages,
      #chat,
      #item-list,
      #item-scroller,
      #item-offset,
      #items {
        border: 0 !important;
        outline: 0 !important;
        box-shadow: none !important;
        margin: 0 !important;
        scrollbar-width: none !important;
      }
      ::-webkit-scrollbar {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
      }`,
    ];

    if (disableNotePopup) {
      parts.push(`
      .sm-vn-panel,
      .sm-local-notes-panel,
      .sm-vn-dock,
      #yt-rn-tooltip,
      .rn-tooltip {
        display: none !important;
      }`);
    }

    const useGreenTextOutline = greenScreen && (!horizontal || transparentBubbles);

    if (greenScreen) {
      parts.push(`
      html, body,
      yt-live-chat-app,
      yt-live-chat-renderer,
      #contents,
      #content-pages,
      #chat-messages,
      #chat,
      #item-list,
      #item-scroller,
      #item-offset,
      #items,
      yt-live-chat-item-list-renderer {
        background: #00ff00 !important;
        background-color: #00ff00 !important;
      }
      yt-live-chat-text-message-renderer {
        background: transparent !important;
        border: 0 !important;
      }`);
    }

    if (useGreenTextOutline) {
      /* Crisp outer stroke behind fill (paint-order: stroke fill) so CJK strokes stay sharp; never apply to owner chip */
      parts.push(`
      yt-live-chat-text-message-renderer #message,
      yt-live-chat-text-message-renderer #author-name:not(.owner) {
        font-size: 16px !important;
        font-weight: 600 !important;
        color: #ffffff !important;
        -webkit-text-stroke: 3px #000000 !important;
        paint-order: stroke fill !important;
        text-shadow: none !important;
        -webkit-font-smoothing: antialiased !important;
      }
      yt-live-chat-text-message-renderer #author-name.owner,
      yt-live-chat-text-message-renderer #author-name.owner * {
        -webkit-text-stroke: 0 !important;
        text-shadow: none !important;
        font-weight: 600 !important;
      }`);
    }

    if (horizontal) {
      const bubbleBg = greenScreen && transparentBubbles ? "#00ff00" : "#121826";
      parts.push(`
      #item-list.yt-live-chat-renderer,
      yt-live-chat-item-list-renderer,
      #item-scroller.yt-live-chat-item-list-renderer,
      #item-offset.yt-live-chat-item-list-renderer {
        height: 100vh !important;
        min-height: 100vh !important;
        max-height: 100vh !important;
        overflow: hidden !important;
      }
      #items.yt-live-chat-item-list-renderer {
        display: flex !important;
        flex-direction: row !important;
        flex-wrap: nowrap !important;
        align-items: center !important;
        justify-content: flex-end !important;
        gap: 14px !important;
        height: 100vh !important;
        padding: 0 12px !important;
        box-sizing: border-box !important;
        overflow: hidden !important;
        transform: none !important;
      }
      /* Solid pill or chroma-key green bubble (no semi-transparent green bleed) */
      yt-live-chat-text-message-renderer,
      yt-live-chat-paid-message-renderer,
      yt-live-chat-membership-item-renderer {
        flex: 0 0 auto !important;
        width: auto !important;
        max-width: 520px !important;
        padding: 6px 14px !important;
        margin: 0 !important;
        border: 0 !important;
        border-radius: 999px !important;
        background: ${bubbleBg} !important;
        background-color: ${bubbleBg} !important;
        box-shadow: none !important;
        color: #ffffff !important;
        text-shadow: none !important;
        white-space: nowrap !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
      }
      yt-live-chat-text-message-renderer #content,
      yt-live-chat-text-message-renderer #message-container,
      yt-live-chat-text-message-renderer #message {
        display: inline !important;
        white-space: nowrap !important;
      }
      yt-live-chat-text-message-renderer #author-name {
        white-space: nowrap !important;
      }`);
    }

    return parts.join("\n");
  }

  function normalizePopoutConfig(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      targetUrl: typeof src.targetUrl === "string" ? src.targetUrl.trim() : "",
      greenScreen: Boolean(src.greenScreen),
      horizontal: Boolean(src.horizontal),
      transparentBubbles: Boolean(src.transparentBubbles),
      disableNotePopup: Boolean(src.disableNotePopup),
    };
  }

  function applyPopoutStyle(rawCfg) {
    if (typeof document === "undefined" || typeof window === "undefined") return false;
    const cfg = normalizePopoutConfig(rawCfg);
    const isTopWindow = window.top === window;
    const active =
      (cfg.greenScreen || cfg.horizontal || cfg.disableNotePopup) &&
      matchesPopoutLocation(window.location.href, cfg.targetUrl, { isTopWindow });

    const existing = document.getElementById(STYLE_ID);
    if (!active) {
      if (existing) existing.remove();
      delete document.documentElement.dataset.smPopoutNoPopup;
      return false;
    }

    if (cfg.disableNotePopup) {
      document.documentElement.dataset.smPopoutNoPopup = "1";
    } else {
      delete document.documentElement.dataset.smPopoutNoPopup;
    }

    const css = buildPopoutCss(cfg);
    const el = existing || document.createElement("style");
    el.id = STYLE_ID;
    el.textContent = css;
    if (!existing) {
      (document.head || document.documentElement).appendChild(el);
    }
    return true;
  }

  globalScope.PopoutStyle = {
    STYLE_ID,
    parsePopoutTarget,
    matchesPopoutLocation,
    buildPopoutCss,
    normalizePopoutConfig,
    applyPopoutStyle,
  };

  // Auto-init inside Chrome extension content script context
  if (
    typeof chrome !== "undefined" &&
    chrome.storage &&
    chrome.storage.local &&
    typeof window !== "undefined" &&
    globalScope.AppConfig &&
    globalScope.AppConfig.POPOUT_STYLE_KEY
  ) {
    const key = globalScope.AppConfig.POPOUT_STYLE_KEY;
    chrome.storage.local.get([key], (res) => {
      applyPopoutStyle(res ? res[key] : null);
    });
    if (chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes[key]) {
          applyPopoutStyle(changes[key].newValue);
        }
      });
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
