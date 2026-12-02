/* unified_yt_read.js - how the two-platform chat window reads a YouTube live chat, as an ordered strategy chain.
 *
 *   A "header"  the live poller (no tab), with a session declarativeNetRequest rule that makes the poller's own
 *               requests to /live_chat and /youtubei/v1/live_chat/get_live_chat carry Origin / Referer
 *               https://www.youtube.com instead of chrome-extension://<id> (YouTube answers 403 to that origin).
 *   B "frame"   a hidden https://www.youtube.com/live_chat iframe inside the window; the extension's own content
 *               scripts in that frame (chat_collector + unified_yt_relay) send its messages back here.
 *   C "window"  the chat popout window (the old fallback), read the same way as B.
 *
 * Auto mode tries A, then B, then C, and moves on when a strategy reports a failure (403, 429, no relay from the
 * frame in time). A forced strategy (?ytRead=a|b|c, or chrome.storage.local sm_yt_read_strategy) runs alone and
 * reports its own failure instead of falling through, so each one can be tested separately.
 *
 * The rules and the chain are pure (no chrome.*): unified_chat.js supplies the runners and the DNR API.
 */
(function (root) {
  const CODES = ["a", "b", "c"];
  const NAMES = { a: "header", b: "frame", c: "window" };
  const STORE_KEY = "sm_yt_read_strategy";
  const QUERY_KEY = "ytRead";
  // session rule ids owned by this file (no other code in the extension uses DNR rules); one pair per chat window
  const RULE_BASE = 4700000;
  const RULE_FALLBACK_IDS = { header: 4699998, frame: 4699999 }; // when the window's tab id is unknown
  const YT = "https://www.youtube.com";
  const LOG_MAX = 50;

  /** "a" | "b" | "c" from a query value or the stored setting (query wins); null = auto. */
  function parseForced(queryValue, storedValue) {
    for (const v of [queryValue, storedValue]) {
      const s = String(v == null ? "" : v).trim().toLowerCase();
      if (!s || s === "auto") continue;
      if (CODES.includes(s)) return s;
      const byName = CODES.find((c) => NAMES[c] === s);
      if (byName) return byName;
    }
    return null;
  }

  /** The strategies to try, in order. */
  function orderFor(forced) {
    return forced && CODES.includes(forced) ? [forced] : CODES.slice();
  }

  const validTab = (scope) => Number.isInteger(scope && scope.tabId) && scope.tabId >= 0 && scope.tabId < 100000000;

  const MAX_SLOTS = 8;

  /** The rule ids of one chat window ({ header, frame }) for slot 0 (backward compatible). */
  function ruleIds(scope) {
    if (!validTab(scope)) return { ...RULE_FALLBACK_IDS };
    return { header: RULE_BASE + scope.tabId * 2, frame: RULE_BASE + scope.tabId * 2 + 1 };
  }

  /** Slot-specific rule IDs so multiple YouTube channels in one window never collide. */
  function ruleIdsForSlot(scope, slotIndex) {
    const idx = Number.isInteger(slotIndex) && slotIndex > 0 ? slotIndex % MAX_SLOTS : 0;
    if (idx === 0) return ruleIds(scope);
    const base = validTab(scope) ? RULE_BASE + 1000000 + scope.tabId * MAX_SLOTS + idx : 4699900 + idx;
    return { header: base, frame: ruleIds(scope).frame };
  }

  /** Narrows a rule to requests of this chat window's tab (tight) or, when the tab is unknown, of this extension. */
  function scoped(condition, scope) {
    if (validTab(scope)) return { ...condition, tabIds: [scope.tabId] };
    return { ...condition, initiatorDomains: [scope.extensionId] };
  }

  /** Strategy A: rewrites Origin / Referer of this window's own requests to the two chat endpoints only. */
  function headerRule(scope, videoId, slotIndex) {
    const ids = slotIndex ? ruleIdsForSlot(scope, slotIndex) : ruleIds(scope);
    return {
      id: ids.header,
      priority: 1,
      action: {
        type: "modifyHeaders",
        requestHeaders: [
          { header: "origin", operation: "set", value: YT },
          { header: "referer", operation: "set", value: `${YT}/live_chat?is_popout=1&v=${videoId}` },
        ],
      },
      condition: scoped(
        {
          // /live_chat?... (the chat page the poller loads once) and /youtubei/v1/live_chat/get_live_chat (each poll)
          regexFilter: "^https://www\\.youtube\\.com/(live_chat\\?|youtubei/v1/live_chat/get_live_chat\\?)",
          resourceTypes: ["xmlhttprequest"],
          requestMethods: ["get", "post"],
        },
        scope,
      ),
    };
  }

  /** Strategy B: lets the live_chat page load inside this extension's own window (frame-blocking headers removed). */
  function frameRule(scope) {
    return {
      id: ruleIds(scope).frame,
      priority: 1,
      action: {
        type: "modifyHeaders",
        responseHeaders: [
          { header: "x-frame-options", operation: "remove" },
          { header: "content-security-policy", operation: "remove" },
        ],
      },
      condition: scoped({ regexFilter: "^https://www\\.youtube\\.com/live_chat\\?", resourceTypes: ["sub_frame"] }, scope),
    };
  }

  /** The hidden iframe's URL (embed_domain = the extension id, the parent's host, so YouTube allows the embed). */
  function frameUrl(videoId, extensionId) {
    return `${YT}/live_chat?v=${encodeURIComponent(videoId)}&embed_domain=${encodeURIComponent(extensionId)}`;
  }

  /** Replaces this window's session rules with `rules` (empty = remove them). Resolves to { ok, error? }; never throws. */
  async function applyRules(dnr, scope, rules, removeIds) {
    if (!dnr || typeof dnr.updateSessionRules !== "function") return { ok: false, error: "declarativeNetRequest unavailable" };
    try {
      const toRemove = Array.isArray(removeIds) ? removeIds : Object.values(ruleIds(scope));
      await dnr.updateSessionRules({ removeRuleIds: toRemove, addRules: rules || [] });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  }

  /**
   * The chain. runners[code](ctx) starts a strategy and returns { stop() }; it calls ctx.ok() once messages flow
   * (or the source is confirmed), ctx.fail(reason) when it cannot read, ctx.log(text) for the debug log, and
   * ctx.status(state) for its own state (connecting, running, ended...). Calls from a stopped attempt are ignored.
   */
  function createChain(options) {
    const opts = options || {};
    const order = opts.order && opts.order.length ? opts.order.slice() : CODES.slice();
    const forced = !!opts.forced;
    const now = opts.now || (() => Date.now());
    const entries = [];
    let index = -1;
    let handle = null;
    let attempt = 0;
    let state = "idle";
    let reason = "";

    function log(text) {
      const code = order[index] || "-";
      const entry = { at: now(), code, text: String(text) };
      entries.push(entry);
      if (entries.length > LOG_MAX) entries.shift();
      if (opts.onLog) opts.onLog(entry);
    }

    function report() {
      if (opts.onStatus) opts.onStatus({ code: order[index] || null, name: NAMES[order[index]] || null, state, reason, forced, index, total: order.length });
    }

    function stopCurrent() {
      const h = handle;
      handle = null;
      attempt += 1; // late calls from the old attempt are dropped
      if (h && typeof h.stop === "function") {
        try {
          h.stop();
        } catch (e) {
          /* a runner that fails to stop must not break the chain */
        }
      }
    }

    function begin(i) {
      stopCurrent();
      index = i;
      const code = order[i];
      const mine = attempt;
      const live = () => mine === attempt;
      state = "connecting";
      reason = "";
      log(`start ${code.toUpperCase()} (${NAMES[code]})`);
      report();
      const ctx = {
        code,
        log: (text) => live() && log(text),
        status: (s, r) => {
          if (!live()) return;
          state = s;
          if (r !== undefined) reason = r;
          report();
        },
        ok: () => {
          if (!live() || state === "running") return;
          state = "running";
          log(`${code.toUpperCase()} ok`);
          report();
        },
        fail: (r) => {
          if (!live()) return;
          log(`${code.toUpperCase()} failed: ${r || "unknown"}`);
          if (!forced && i + 1 < order.length) return begin(i + 1);
          stopCurrent();
          state = "error";
          reason = r || "unknown";
          report();
        },
      };
      const runner = opts.runners && opts.runners[code];
      if (typeof runner !== "function") return ctx.fail("no runner");
      let h = null;
      try {
        h = runner(ctx) || null;
      } catch (e) {
        return ctx.fail(String((e && e.message) || e));
      }
      if (live()) handle = h;
      else if (h && typeof h.stop === "function") {
        // it failed (or was replaced) before returning: stop it now that its handle exists
        try {
          h.stop();
        } catch (e) {
          /* ignore */
        }
      }
    }

    return {
      start() {
        begin(0);
      },
      stop() {
        if (index < 0) return;
        stopCurrent();
        log("stopped");
        state = "stopped";
        report();
      },
      current: () => order[index] || null,
      state: () => state,
      log: () => entries.slice(),
      order: () => order.slice(),
    };
  }

  /** One debug log line, e.g. "18:12:53 [A] start A (header)". */
  function formatLog(entry) {
    const d = new Date(entry.at);
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} [${String(entry.code).toUpperCase()}] ${entry.text}`;
  }

  /**
   * Probes each strategy in `order` (default ["a","b","c"]) sequentially, stopping each runner as soon as it reports
   * ok or fail, so the user can verify whether B and C also succeed even when A works.
   */
  function createProbeSequence(options) {
    const opts = options || {};
    const order = opts.order && opts.order.length ? opts.order.slice() : CODES.slice();
    const now = opts.now || (() => Date.now());
    const results = order.map((code) => ({
      code,
      name: NAMES[code] || code,
      status: "pending",
      ms: null,
      reason: "",
    }));
    let index = -1;
    let handle = null;
    let stopped = false;
    let attempt = 0;

    function emit(done) {
      if (opts.onUpdate) {
        opts.onUpdate({
          done: !!done,
          results: results.map((r) => ({ ...r })),
        });
      }
    }

    function stopCurrent() {
      const h = handle;
      handle = null;
      attempt += 1;
      if (h && typeof h.stop === "function") {
        try {
          h.stop();
        } catch (e) {
          /* ignore */
        }
      }
    }

    function next(i) {
      stopCurrent();
      if (stopped || i >= order.length) {
        emit(true);
        return;
      }
      index = i;
      const code = order[i];
      const mine = attempt;
      const live = () => !stopped && mine === attempt;
      const startedAt = now();
      results[i] = { ...results[i], status: "running", ms: null, reason: "" };
      emit(false);

      const finish = (status, reason) => {
        if (!live()) return;
        results[i] = {
          ...results[i],
          status,
          ms: Math.max(0, now() - startedAt),
          reason: reason ? String(reason) : "",
        };
        stopCurrent();
        emit(i + 1 >= order.length);
        if (i + 1 < order.length) next(i + 1);
      };

      const ctx = {
        code,
        log: (text) => {
          if (live() && opts.onLog) opts.onLog({ at: now(), code, text: String(text) });
        },
        status: () => {},
        ok: () => finish("ok", ""),
        fail: (r) => finish("fail", r || "unknown"),
      };
      const runner = opts.runners && opts.runners[code];
      if (typeof runner !== "function") return ctx.fail("no runner");
      let h = null;
      try {
        h = runner(ctx) || null;
      } catch (e) {
        return ctx.fail(String((e && e.message) || e));
      }
      if (live()) handle = h;
      else if (h && typeof h.stop === "function") {
        try {
          h.stop();
        } catch (e) {
          /* ignore */
        }
      }
    }

    return {
      start() {
        stopped = false;
        next(0);
      },
      stop() {
        stopped = true;
        stopCurrent();
        emit(true);
      },
      results: () => results.map((r) => ({ ...r })),
    };
  }

  const api = {
    CODES,
    NAMES,
    STORE_KEY,
    QUERY_KEY,
    MAX_SLOTS,
    ruleIds,
    ruleIdsForSlot,
    parseForced,
    orderFor,
    headerRule,
    frameRule,
    frameUrl,
    applyRules,
    createChain,
    createProbeSequence,
    formatLog,
  };
  root.UnifiedYtRead = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
