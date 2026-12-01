/* dom_fallback.js - read chat messages from the elements YouTube has rendered (live chat and replay frames).
 *
 * The fallback when the fetch hook sees nothing (adapters/yt/fetch_interceptor.js). Moved out of
 * extension/js/cloud/chat_collector.js, which keeps the per-frame state (ids seen, offsets, upload queue).
 *
 *   KINDS / SELECTOR             the message renderers and their kinds
 *   readElement(el)              -> { id, authorId, authorName, message, amountText, kind, isMember, memberLabel,
 *                                     usec, timestampText } or null when the element has no id / author yet
 *   observe(root, onElement)     calls onElement for every message element already there and added later;
 *                                returns the MutationObserver (call disconnect() to stop)
 *
 * The author name ignores what the extension itself put into #author-name (restored names, custom nicknames),
 * so the original @handle is read even after the name was restored on screen.
 */
(function (root) {
  const KINDS = {
    "yt-live-chat-text-message-renderer": "text",
    "yt-live-chat-paid-message-renderer": "paid",
    "yt-live-chat-paid-sticker-renderer": "sticker",
    "yt-live-chat-membership-item-renderer": "membership",
    "ytd-sponsorships-live-chat-gift-purchase-announcement-renderer": "gift",
  };
  const SELECTOR = Object.keys(KINDS).join(", ");

  /** The member badge's tooltip ("Member (6 months)"), from the renderer data or the rendered badge. */
  function memberLabel(el, data) {
    for (const b of data.authorBadges || []) {
      const r = b && b.liveChatAuthorBadgeRenderer;
      if (r && r.customThumbnail && (r.tooltip || (r.accessibility && r.accessibility.accessibilityData))) {
        return r.tooltip || r.accessibility.accessibilityData.label || "";
      }
    }
    const badge = el.querySelector('yt-live-chat-author-badge-renderer[type="member"]');
    if (!badge) return "";
    const img = badge.querySelector("img");
    return badge.getAttribute("aria-label") || (img && img.getAttribute("alt")) || "";
  }

  function readElement(el) {
    const id = el.id || el.getAttribute("id");
    if (!id) return null;
    const data = el.data || (el.__data && el.__data.data) || {};
    const header = data.header && data.header.liveChatSponsorshipsHeaderRenderer;
    const authorId = data.authorExternalChannelId || (header && header.authorExternalChannelId) || null;
    // the core may have replaced the visible name; the original @handle stays on the element
    const nameEl = el.querySelector("#author-name");
    // after a restore the original text sits in a hidden container inside #author-name, next to the restored
    // name; custom nicknames ([data-rn-own]) live there too and are not the author's name
    const nativeEl = (nameEl && nameEl.querySelector(":scope > .rn-native-hidden")) || nameEl;
    let nativeText = "";
    if (nativeEl) {
      for (const child of nativeEl.childNodes) {
        if (child.nodeType === 1 && (child.hasAttribute("data-rn-own") || child.classList.contains("rn-restored-name"))) continue;
        nativeText += child.textContent || "";
      }
    }
    const authorName = ((nameEl && (nameEl.dataset.rnTargetHandle || nativeText)) || "").trim();
    if (!authorName && !authorId) return null;
    const kind = KINDS[el.localName] || "text";
    // a gift announcement has no #message; its header line says how many memberships were gifted
    const messageEl = el.querySelector(kind === "gift" ? "#primary-text" : "#message");
    // keep emoji alt text so custom emotes do not vanish silently
    const message = messageEl
      ? [...messageEl.childNodes].map((n) => (n.nodeName === "IMG" ? n.alt || "" : n.textContent || "")).join("").trim()
      : "";
    const amountEl = el.querySelector("#purchase-amount, #purchase-amount-chip");
    const tsEl = el.querySelector("#timestamp");
    return {
      id,
      authorId,
      authorName,
      message,
      amountText: ((amountEl && amountEl.textContent) || "").trim(),
      kind,
      isMember: !!el.querySelector('yt-live-chat-author-badge-renderer[type="member"]'),
      memberLabel: memberLabel(el, data),
      usec: Number(data.timestampUsec),
      timestampText: (tsEl && tsEl.textContent) || "",
    };
  }

  function observe(rootEl, onElement) {
    rootEl.querySelectorAll(SELECTOR).forEach(onElement);
    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(SELECTOR)) onElement(node);
          if (node.firstElementChild) node.querySelectorAll(SELECTOR).forEach(onElement);
        }
      }
    });
    mo.observe(rootEl, { childList: true, subtree: true });
    return mo;
  }

  const api = { KINDS, SELECTOR, memberLabel, readElement, observe };
  root.IngestYtDom = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);