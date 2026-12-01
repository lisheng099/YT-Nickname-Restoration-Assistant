/* priority_queue.js - work queue for channel lookups, ordered by priority.
 *
 * Comment-section authors are first stored as "known but not looked up" (handle <-> channelId). When the scanner
 * sees one scroll into view it calls bump() with PRIORITY.VISIBLE, so on-screen viewers are resolved before the
 * backlog. Keys are unique: pushing a key that is already queued keeps one entry and raises its priority.
 * Equal priorities leave in insertion order. Queues stay small (a few hundred), so pop() scans linearly.
 */
(function (root) {
  const PRIORITY = { LOW: 0, NORMAL: 1, VISIBLE: 2, URGENT: 3 };

  function createPriorityQueue(options) {
    const maxSize = (options && options.maxSize) || 2000;
    // key -> { key, item, priority, seq }; Map keeps insertion order but we order by seq explicitly.
    const entries = new Map();
    let seq = 0;

    function evictOne() {
      let worst = null;
      for (const e of entries.values()) {
        if (!worst || e.priority < worst.priority || (e.priority === worst.priority && e.seq < worst.seq)) worst = e;
      }
      if (worst) entries.delete(worst.key);
    }

    /** Adds the item, or raises the priority of an already queued key (the item is replaced only on a raise). */
    function push(key, item, priority) {
      const p = Number.isFinite(priority) ? priority : PRIORITY.NORMAL;
      const existing = entries.get(key);
      if (existing) {
        if (p > existing.priority) {
          existing.priority = p;
          existing.item = item;
        }
        return false;
      }
      if (entries.size >= maxSize) evictOne();
      entries.set(key, { key, item, priority: p, seq: seq++ });
      return true;
    }

    /** Raises the priority of a queued key; returns false when the key is not queued. */
    function bump(key, priority) {
      const e = entries.get(key);
      if (!e) return false;
      if (priority > e.priority) e.priority = priority;
      return true;
    }

    /** Removes and returns { key, item, priority } of the highest priority entry, or null when empty. */
    function pop() {
      let best = null;
      for (const e of entries.values()) {
        if (!best || e.priority > best.priority || (e.priority === best.priority && e.seq < best.seq)) best = e;
      }
      if (!best) return null;
      entries.delete(best.key);
      return { key: best.key, item: best.item, priority: best.priority };
    }

    return {
      push,
      bump,
      pop,
      has: (key) => entries.has(key),
      remove: (key) => entries.delete(key),
      clear: () => entries.clear(),
      get size() {
        return entries.size;
      },
    };
  }

  const api = { PRIORITY, createPriorityQueue };
  root.IngestQueue = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
