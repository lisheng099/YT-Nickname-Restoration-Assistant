/* multi_chat_sources.js - N-channel source detection, normalization, legacy migration, and native chat URLs (pure). */
(function (root) {
  "use strict";

  const MAX_CHANNELS = 8;
  const PLATFORMS = ["auto", "youtube", "twitch"];
  const YT_VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;
  const YT_CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
  const TW_LOGIN_RE = /^[a-z0-9_]{1,25}$/;
  const SLOT_COLORS = [
    "#ef4444",
    "#9146ff",
    "#0ea5e9",
    "#10b981",
    "#f59e0b",
    "#ec4899",
    "#6366f1",
    "#14b8a6",
  ];

  function detectSourcePlatform(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    const lower = s.toLowerCase();
    if (/(^|\/\/|\.)twitch\.tv(\/|$)/i.test(lower)) return "twitch";
    if (/(^|\/\/|\.)(youtube\.com|youtu\.be)(\/|$)/i.test(lower)) return "youtube";
    if (YT_CHANNEL_ID_RE.test(s)) return "youtube";
    if (s.startsWith("@")) return "youtube";
    if (YT_VIDEO_RE.test(s) && (/[A-Z-]/.test(s) || !TW_LOGIN_RE.test(s))) return "youtube";
    if (TW_LOGIN_RE.test(lower)) return "twitch";
    return null;
  }

  function resolvePlatform(slot) {
    if (!slot || typeof slot !== "object") return "youtube";
    if (slot.platform === "youtube" || slot.platform === "twitch") return slot.platform;
    return detectSourcePlatform(slot.input) || "youtube";
  }

  function defaultChannels() {
    return [{ id: "ch1", platform: "auto", input: "", label: "" }];
  }

  function normalizeChannel(raw, index, usedIds) {
    const obj = raw && typeof raw === "object" ? raw : {};
    let id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 32) : `ch${index + 1}`;
    while (usedIds && usedIds.has(id)) id = `${id}_${index + 1}`;
    if (usedIds) usedIds.add(id);
    const platform = PLATFORMS.includes(obj.platform) ? obj.platform : "auto";
    const input = typeof obj.input === "string" ? obj.input.trim().slice(0, 500) : "";
    const label = typeof obj.label === "string" ? obj.label.trim().slice(0, 40) : "";
    return { id, platform, input, label };
  }

  /**
   * Normalizes profile channels array; falls back to migrating legacy `{ yt, tw }` when `channels` is absent.
   * Always returns at least 1 slot (default 1 empty auto slot) and at most MAX_CHANNELS slots.
   */
  function normalizeChannels(rawChannels, legacySources) {
    const used = new Set();
    const out = [];
    if (Array.isArray(rawChannels) && rawChannels.length > 0) {
      for (let i = 0; i < rawChannels.length && out.length < MAX_CHANNELS; i++) {
        out.push(normalizeChannel(rawChannels[i], i, used));
      }
      return out;
    }
    if (legacySources && typeof legacySources === "object") {
      const yt = typeof legacySources.yt === "string" ? legacySources.yt.trim() : "";
      const tw = typeof legacySources.tw === "string" ? legacySources.tw.trim() : "";
      if (yt) out.push(normalizeChannel({ id: "ch1", platform: "youtube", input: yt }, out.length, used));
      if (tw) out.push(normalizeChannel({ id: out.length ? "ch2" : "ch1", platform: "twitch", input: tw }, out.length, used));
    }
    return out.length > 0 ? out : defaultChannels();
  }

  /** Derives legacy `{ yt, tw }` from channels (first YT input and first Twitch input) for backwards compatibility. */
  function deriveLegacySources(channels) {
    let yt = "";
    let tw = "";
    for (const ch of Array.isArray(channels) ? channels : []) {
      const inp = String((ch && ch.input) || "").trim();
      if (!inp) continue;
      const plat = resolvePlatform(ch);
      if (plat === "youtube" && !yt) yt = inp;
      else if (plat === "twitch" && !tw) tw = inp;
    }
    return { yt, tw };
  }

  function slotColor(index) {
    const i = Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0;
    return SLOT_COLORS[i % SLOT_COLORS.length];
  }

  /** Returns the native popout chat URL for one-click jump/reply (read-only multi-chat -> native input). */
  function nativeChatUrl(platform, identifier) {
    const id = String(identifier || "").trim();
    if (!id) return null;
    if (platform === "youtube") {
      if (!YT_VIDEO_RE.test(id)) return null;
      return `https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(id)}`;
    }
    if (platform === "twitch") {
      const login = id.toLowerCase().replace(/^#/, "");
      if (!TW_LOGIN_RE.test(login)) return null;
      return `https://www.twitch.tv/popout/${encodeURIComponent(login)}/chat?popout=`;
    }
    return null;
  }

  const api = {
    MAX_CHANNELS,
    PLATFORMS,
    SLOT_COLORS,
    detectSourcePlatform,
    resolvePlatform,
    defaultChannels,
    normalizeChannel,
    normalizeChannels,
    deriveLegacySources,
    slotColor,
    nativeChatUrl,
  };
  root.SmMultiChatSources = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
