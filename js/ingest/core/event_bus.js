/* event_bus.js - fan-in for every adapter, fan-out to consumers.
 *
 * Adapters call publish() with UnifiedChatMessage objects (already through IngestSchema.normalizeMessage).
 * The bus drops messages it has seen (same IngestSchema.messageKey), keeps the newest `maxBuffer` for late
 * subscribers, and hands each subscriber the batch of new messages from one publish() call.
 *
 * Memory bounds: the dedupe set holds at most `maxSeen` keys; when it is full the oldest half is forgotten,
 * which keeps an 8 hour stream flat. A subscriber that throws does not stop the others.
 */
(function (root) {
  function keyOf(msg) {
    const schema = root.IngestSchema || (typeof require !== "undefined" ? require("./schema.js") : null);
    return schema.messageKey(msg);
  }

  function createEventBus(options) {
    const maxBuffer = (options && options.maxBuffer) || 300;
    const maxSeen = (options && options.maxSeen) || 20000;
    const onError = (options && options.onError) || function () {};
    let seen = new Set();
    let buffer = [];
    const subscribers = new Set();

    function remember(key) {
      if (seen.size >= maxSeen) {
        const keep = [...seen].slice(Math.floor(seen.size / 2));
        seen = new Set(keep);
      }
      seen.add(key);
    }

    /** Publishes one message or an array; returns the messages that were new (also sent to subscribers). */
    function publish(input) {
      const list = Array.isArray(input) ? input : [input];
      const fresh = [];
      for (const msg of list) {
        if (!msg || typeof msg !== "object") continue;
        const key = keyOf(msg);
        if (seen.has(key)) continue;
        remember(key);
        fresh.push(msg);
      }
      if (fresh.length === 0) return fresh;
      buffer = buffer.concat(fresh);
      if (buffer.length > maxBuffer) buffer = buffer.slice(buffer.length - maxBuffer);
      for (const fn of [...subscribers]) {
        try {
          fn(fresh);
        } catch (e) {
          onError(e);
        }
      }
      return fresh;
    }

    /** Calls fn(batch) for every later publish. Returns an unsubscribe function. */
    function subscribe(fn) {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    }

    return {
      publish,
      subscribe,
      /** The newest buffered messages (a copy), optionally only those of one platform. */
      recent: (platform) => (platform ? buffer.filter((m) => m.platform === platform) : buffer.slice()),
      clear() {
        seen = new Set();
        buffer = [];
      },
      stats: () => ({ buffered: buffer.length, seen: seen.size, subscribers: subscribers.size }),
    };
  }

  const api = { createEventBus };
  root.IngestCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
