/* known_channels.js - handle <-> channelId index filled from intercepted comment responses.
 *
 * The comment section shows "@handle" links without the UC channel id, so a viewer could only be keyed by handle
 * until the channel page was fetched. /next already carries both, so the interceptor feeds them here and
 * NameTarget.channelIdOf() uses channelIdFor() to give the viewer its permanent id immediately.
 * Bounded (oldest entries are dropped) and case-insensitive on the handle, like YouTube.
 */
(function (root) {
  const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
  const HANDLE = /^@[^\s/?#&,]{1,60}$/;

  function createKnownChannels(options) {
    const max = (options && options.max) || 5000;
    const byHandle = new Map(); // "@handle" lower case -> channelId
    const byId = new Map(); // channelId -> "@handle" as written

    function evict() {
      const oldest = byHandle.keys().next().value;
      const id = byHandle.get(oldest);
      byHandle.delete(oldest);
      if (byId.get(id) && byId.get(id).toLowerCase() === oldest) byId.delete(id);
    }

    /** Stores one pair; invalid input is ignored. Returns true when the pair is new or changed. */
    function add(handle, channelId) {
      if (typeof handle !== "string" || typeof channelId !== "string") return false;
      const h = handle.trim();
      if (!HANDLE.test(h) || !CHANNEL_ID.test(channelId)) return false;
      const key = h.toLowerCase();
      if (byHandle.get(key) === channelId) return false;
      if (byHandle.has(key)) byHandle.delete(key); // re-insert so it counts as recent
      else if (byHandle.size >= max) evict();
      byHandle.set(key, channelId);
      byId.set(channelId, h);
      return true;
    }

    return {
      add,
      /** Adds every candidate that has both a handle and a channel id; returns how many were new. */
      addCandidates(list) {
        let n = 0;
        for (const c of Array.isArray(list) ? list : []) if (c && add(c.handle, c.channelId)) n++;
        return n;
      },
      channelIdFor: (handle) => (typeof handle === "string" ? byHandle.get(handle.trim().toLowerCase()) || "" : ""),
      handleFor: (channelId) => byId.get(channelId) || "",
      get size() {
        return byHandle.size;
      },
      clear() {
        byHandle.clear();
        byId.clear();
      },
    };
  }

  const api = { createKnownChannels };
  root.IngestKnownChannels = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
