/* channel_resolver.js - the restored channel name for a YouTube @handle, for pages outside YouTube.
 *
 * Asks the extension's background (RESOLVE_CHANNEL_INFO, the same throttled fetcher and cache the chat panel
 * uses): first the cache only, then, on a miss, a normal-priority fetch. At most `concurrency` fetches run at
 * once, the same handle is asked once, and answers are remembered for the page's life (bounded).
 *
 *   create({ send, ttlMs, concurrency, decode, max })  send(message) -> Promise<response | null>
 *   resolver.resolve("@handle") -> Promise<{ name, subs } | null>
 */
(function (root) {
  const HANDLE = /^@[^\s]{1,60}$/;

  function create(options) {
    const opts = options || {};
    if (typeof opts.send !== "function") throw new Error("channel resolver needs send()");
    const ttlMs = opts.ttlMs || 7 * 86400000;
    const concurrency = opts.concurrency || 3;
    const max = opts.max || 3000;
    const decode = opts.decode || ((s) => s);
    const known = new Map(); // key -> { name, subs } | null
    const pending = new Map(); // key -> Promise
    const waiting = [];
    let active = 0;

    function remember(key, value) {
      if (known.size >= max) known.delete(known.keys().next().value);
      known.set(key, value);
    }

    function slot() {
      if (active < concurrency) {
        active++;
        return Promise.resolve();
      }
      return new Promise((resolve) => waiting.push(resolve));
    }

    function release() {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }

    function answer(res) {
      if (!res || !res.success) return null;
      const raw = res.fromCache ? res.name : decode(res.nameRaw);
      if (!raw || raw === "YouTube") return null;
      return { name: String(raw), subs: Number(res.subs) || 0 };
    }

    async function lookup(handle, key) {
      const cached = await opts.send({ type: "RESOLVE_CHANNEL_INFO", handle, ttlMs, cacheOnly: true });
      const hit = answer(cached);
      if (hit || !(cached && cached.miss)) return hit;
      await slot();
      try {
        return answer(await opts.send({ type: "RESOLVE_CHANNEL_INFO", handle, ttlMs, priority: "normal" }));
      } finally {
        release();
      }
    }

    return {
      resolve(handle) {
        if (typeof handle !== "string" || !HANDLE.test(handle.trim())) return Promise.resolve(null);
        const key = handle.trim().toLowerCase();
        if (known.has(key)) return Promise.resolve(known.get(key));
        if (pending.has(key)) return pending.get(key);
        const p = lookup(handle.trim(), key)
          .catch(() => null)
          .then((value) => {
            pending.delete(key);
            remember(key, value);
            return value;
          });
        pending.set(key, p);
        return p;
      },
      peek: (handle) => (typeof handle === "string" ? known.get(handle.trim().toLowerCase()) : undefined),
      stats: () => ({ known: known.size, pending: pending.size, active }),
    };
  }

  const api = { create };
  root.IngestYtChannels = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);