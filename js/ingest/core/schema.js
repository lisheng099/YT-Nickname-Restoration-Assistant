/* schema.js - the one message / viewer shape every ingest adapter produces and every consumer reads.
 *
 * Adapters (YouTube fetch hook, live poller, Twitch IRC, DOM fallback ...) turn platform data into raw objects and
 * pass them through normalizeMessage(); everything after that (event bus, storage, UI) only sees the shapes below.
 * Pure functions, no I/O, loadable in a content script, a service worker, an extension page or Node tests.
 *
 * UnifiedChatMessage {
 *   platform: "youtube" | "twitch",
 *   id: string,                 platform message id ("" when the source has none)
 *   authorId: string,           YouTube: UC... channel id. Twitch: numeric user-id (permanent, unlike the login)
 *   authorName: string,         display name at the time of the message
 *   authorHandle: string|null,  YouTube "@handle" or Twitch login, when known
 *   message: string,
 *   kind: "text"|"paid"|"sticker"|"membership"|"gift"|"bits"|"sub"|"subgift"|"raid",
 *   amount: number,             paid amount / bits count, 0 when none
 *   amountText: string|null,    the amount as the platform displayed it ("NT$150")
 *   currency: string|null,      ISO 4217 code when known
 *   isMember: boolean,          YouTube member / Twitch subscriber
 *   memberMonths: number,       0 when unknown
 *   timestamp: string|null,     ISO 8601
 *   offsetSec: number|null,     seconds from the start of a replay, null for live messages
 *   images: [{ url, alt }]      emotes / stickers whose url passed isAllowedImageUrl
 *   authorPhoto: string,        avatar url that passed isAllowedImageUrl, "" when none / not allowed
 *   authorType: "owner"|"moderator"|"member"|""   "member" when not given but isMember is true
 * }
 *
 * ViewerCandidate { platform, id, name, handle, channelId }  channelId is set only for YouTube UC... ids.
 */
(function (root) {
  const PLATFORMS = ["youtube", "twitch"];
  const KINDS = ["text", "paid", "sticker", "membership", "gift", "bits", "sub", "subgift", "raid"];
  const AUTHOR_TYPES = ["owner", "moderator", "member"];
  const LIMITS = { MESSAGE: 1000, NAME: 100, ID: 128, IMAGES: 20, ALT: 100 };
  const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

  // Hosts the extensions may load images from. Anything else (including http:) is dropped.
  const IMAGE_HOSTS = [
    "yt3.ggpht.com",
    "yt4.ggpht.com",
    "lh3.googleusercontent.com",
    "yt3.googleusercontent.com",
    "i.ytimg.com",
    "static-cdn.jtvnw.net",
  ];

  function isAllowedImageUrl(url) {
    if (typeof url !== "string" || url.length > 2048) return false;
    let u;
    try {
      u = new URL(url.startsWith("//") ? "https:" + url : url);
    } catch (e) {
      return false;
    }
    return u.protocol === "https:" && !u.username && !u.password && IMAGE_HOSTS.includes(u.hostname);
  }

  function str(value, max) {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
  }

  function isoOrNull(value) {
    if (value === null || value === undefined || value === "") return null;
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }

  function nonNegative(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /** A UnifiedChatMessage from a raw adapter object, or null when it lacks a platform or an author id. */
  function normalizeMessage(raw) {
    if (!raw || typeof raw !== "object") return null;
    if (!PLATFORMS.includes(raw.platform)) return null;
    const authorId = str(raw.authorId, LIMITS.ID);
    if (!authorId) return null;
    const images = [];
    for (const img of Array.isArray(raw.images) ? raw.images : []) {
      if (images.length >= LIMITS.IMAGES) break;
      if (img && isAllowedImageUrl(img.url)) images.push({ url: img.url, alt: str(img.alt, LIMITS.ALT) });
    }
    const isMember = !!raw.isMember;
    const offset = raw.offsetSec === null || raw.offsetSec === undefined ? null : Number(raw.offsetSec);
    const bid = raw.platform === "twitch" && typeof raw.broadcasterId === "string" && /^\d{1,20}$/.test(raw.broadcasterId.trim())
      ? raw.broadcasterId.trim()
      : null;
    return {
      platform: raw.platform,
      id: str(raw.id, LIMITS.ID),
      authorId,
      authorName: str(raw.authorName, LIMITS.NAME),
      authorHandle: str(raw.authorHandle, LIMITS.NAME) || null,
      broadcasterId: bid,
      message: str(raw.message, LIMITS.MESSAGE),
      kind: KINDS.includes(raw.kind) ? raw.kind : "text",
      amount: nonNegative(raw.amount),
      amountText: str(raw.amountText, LIMITS.NAME) || null,
      currency: /^[A-Za-z]{3}$/.test(raw.currency || "") ? raw.currency.toUpperCase() : null,
      isMember,
      memberMonths: Math.floor(nonNegative(raw.memberMonths)),
      timestamp: isoOrNull(raw.timestamp),
      offsetSec: Number.isFinite(offset) && offset >= 0 ? Math.floor(offset) : null,
      images,
      authorPhoto: isAllowedImageUrl(raw.authorPhoto) ? raw.authorPhoto : "",
      authorType: AUTHOR_TYPES.includes(raw.authorType) ? raw.authorType : isMember ? "member" : "",
    };
  }

  /**
   * Stable dedupe key. Uses the platform message id; sources without one fall back to author + time + text,
   * so the same line read by two adapters (e.g. fetch hook and DOM fallback) is only counted once.
   */
  function messageKey(msg) {
    if (msg.id) return msg.platform + ":" + msg.id;
    return [msg.platform, msg.authorId, msg.timestamp || "", msg.message].join("|");
  }

  /** The viewer a message came from, in the shape the viewer store and the channel resolver work with. */
  function candidateFromMessage(msg) {
    return {
      platform: msg.platform,
      id: msg.authorId,
      name: msg.authorName,
      handle: msg.authorHandle,
      channelId: msg.platform === "youtube" && CHANNEL_ID.test(msg.authorId) ? msg.authorId : null,
    };
  }

  /** Converts a message from replay_parse.parseActions() (snake_case upload shape) into a UnifiedChatMessage. */
  function fromReplayMessage(m) {
    if (!m) return null;
    return normalizeMessage({
      platform: "youtube",
      id: m.id,
      authorId: m.author_id,
      authorName: m.author_name,
      message: m.message,
      kind: m.kind,
      amount: m.amount,
      amountText: m.amount_text,
      isMember: m.is_member,
      memberMonths: m.member_months,
      timestamp: m.timestamp,
      offsetSec: m.offset_sec,
      images: m.images,
      authorPhoto: m.author_photo,
      authorType: m.author_type,
    });
  }

  const api = {
    PLATFORMS,
    KINDS,
    LIMITS,
    IMAGE_HOSTS,
    isAllowedImageUrl,
    normalizeMessage,
    messageKey,
    candidateFromMessage,
    fromReplayMessage,
  };
  root.IngestSchema = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
