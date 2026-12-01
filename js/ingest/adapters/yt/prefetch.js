/* prefetch.js - warm the name cache for comment authors before their comments are rendered.
 *
 * The /next hook (comment_main.js) learns every comment author of a page of comments at once, before YouTube
 * renders them. Each new @handle is queued here and looked up in the extension's own cache (memory / IndexedDB,
 * no request to YouTube), a few at a time, so the restored name is ready when the comment scrolls into view.
 * A handle the page asks for itself (DataBridge.getData) is taken out of the queue: that lookup already runs with
 * the visible-first ordering of DataBridge. Queue order: PRIORITY.VISIBLE first (bump), then the order learned.
 */
(function (root) {
  function create(options) {
    const opts = options || {};
    const Q = opts.queueLib || root.IngestQueue || (typeof require !== "undefined" ? require("../../core/priority_queue.js") : null);
    if (!Q || typeof opts.lookup !== "function") throw new Error("prefetch needs the priority queue and a lookup");
    const queue = Q.createPriorityQueue({ maxSize: opts.maxSize || 500 });
    const batchSize = opts.batchSize || 20;
    const interval = opts.intervalMs || 1500;
    const setT = opts.setTimer || setTimeout;
    const norm = (h) => String(h || "").trim().toLowerCase();
    const isDone = opts.isDone || (() => false);
    let timer = null;
    let busy = false;
    let looked = 0;

    function schedule() {
      if (timer || busy || queue.size === 0) return;
      timer = setT(run, interval);
    }

    async function run() {
      timer = null;
      busy = true;
      try {
        const handles = [];
        while (handles.length < batchSize && queue.size > 0) {
          const next = queue.pop();
          if (next && !isDone(next.key)) handles.push(next.item);
        }
        if (handles.length) {
          looked += handles.length;
          await opts.lookup(handles);
        }
      } catch (e) {
        // a failed cache lookup only means the name is fetched the normal way later
      } finally {
        busy = false;
        schedule();
      }
    }

    return {
      /** Queues handles (@handle strings); ones already cached or asked for are skipped. Returns how many were queued. */
      add(handles) {
        let n = 0;
        for (const h of Array.isArray(handles) ? handles : []) {
          const key = norm(h);
          if (!/^@[^\s]{1,60}$/.test(key) || isDone(key)) continue;
          if (queue.push(key, h, Q.PRIORITY.NORMAL)) n++;
        }
        schedule();
        return n;
      },
      /** Moves a queued handle to the front (it is on screen). */
      bump(handle) {
        return queue.bump(norm(handle), Q.PRIORITY.VISIBLE);
      },
      /** The page asked for this handle itself: no prefetch needed. */
      forget(handle) {
        queue.remove(norm(handle));
      },
      stats: () => ({ queued: queue.size, looked }),
    };
  }

  const api = { create };
  root.IngestPrefetch = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);