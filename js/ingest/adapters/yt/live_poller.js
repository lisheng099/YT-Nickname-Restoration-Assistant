/* live_poller.js - read a YouTube live chat without keeping a YouTube tab open.
 *
 * Loads the chat page of the video once (for the API key, client version and the first continuation), then asks
 * /youtubei/v1/live_chat/get_live_chat for the next batch, waiting the timeoutMs the answer asks for (1 to 10 s).
 * The batches go through the same parser as the replay import (SmReplayParse.parseActions), so a live and a replay
 * message look the same. Requests carry the browser's own cookies (credentials "include"); nothing is sent anywhere
 * but youtube.com.
 *
 * Failure handling: a 429 backs off and, on the second one in a row, the poller stops and reports
 * onFallback("rate_limited") so the caller can open a YouTube tab and use the fetch hook instead. Other errors are
 * retried three times, then reported as state "error". An answer without a continuation means the chat ended.
 *
 * fetch, timers and the parser are injected, so this runs in Node tests without a network.
 */
(function (root) {
  const BASE = "https://www.youtube.com";
  const MIN_DELAY = 1000;
  const MAX_DELAY = 10000;
  const DEFAULT_DELAY = 3000;
  const RATE_LIMIT_DELAY = 8000;
  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

  /** The delay the answer asked for, kept between 1 and 10 seconds. */
  function clampDelay(ms) {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return DEFAULT_DELAY;
    return Math.min(MAX_DELAY, Math.max(MIN_DELAY, Math.round(n)));
  }

  /** { token, timeoutMs } from a liveChatContinuation / liveChatRenderer `continuations` list, or null. */
  function pickContinuation(list) {
    for (const c of Array.isArray(list) ? list : []) {
      const d = c && (c.invalidationContinuationData || c.timedContinuationData || c.reloadContinuationData);
      if (d && typeof d.continuation === "string" && d.continuation) return { token: d.continuation, timeoutMs: d.timeoutMs };
    }
    return null;
  }

  /** The first continuation of the chat page (ytInitialData.contents.liveChatRenderer.continuations). */
  function initialContinuation(data) {
    const r = data && data.contents && data.contents.liveChatRenderer;
    return pickContinuation(r && r.continuations);
  }

  function create(options) {
    const opts = options || {};
    if (!VIDEO_ID.test(opts.videoId || "")) throw new Error("invalid video id");
    const parser = opts.parser || root.SmReplayParse;
    const hook = opts.hook || root.IngestYtFetch || (typeof require !== "undefined" ? require("./fetch_interceptor.js") : null);
    const schema = opts.schema || root.IngestSchema || (typeof require !== "undefined" ? require("../../core/schema.js") : null);
    const doFetch = opts.fetchImpl || (typeof fetch !== "undefined" ? fetch.bind(root) : null);
    if (!parser || !hook || !schema || !doFetch) throw new Error("live poller needs a parser, the fetch hook helpers, the schema and fetch");
    const base = opts.baseUrl || BASE;
    const sleep = opts.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    let running = false;
    let state = "idle";
    let count = 0;

    function setState(next, extra) {
      state = next;
      if (opts.onStatus) opts.onStatus({ state, ...(extra || {}) });
    }

    function emit(rawMessages) {
      const unified = [];
      for (const raw of rawMessages) {
        const m = schema.fromReplayMessage(raw);
        if (m) unified.push(m);
      }
      count += unified.length;
      if (unified.length && opts.onMessages) opts.onMessages(unified);
    }

    async function loadPage() {
      const res = await doFetch(`${base}/live_chat?is_popout=1&v=${opts.videoId}`, { credentials: "include" });
      if (!res.ok) {
        const err = new Error(`chat page ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const html = await res.text();
      const cfg = parser.extractConfig(html);
      const data = parser.extractInitialData(html);
      if (!cfg.apiKey || !cfg.clientVersion || !data) throw new Error("chat page has no chat");
      return { cfg, data };
    }

    async function poll(cfg, token) {
      const res = await doFetch(`${base}/youtubei/v1/live_chat/get_live_chat?key=${cfg.apiKey}&prettyPrint=false`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ context: { client: { clientName: "WEB", clientVersion: cfg.clientVersion } }, continuation: token }),
      });
      if (!res.ok) {
        const err = new Error(`get_live_chat ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return res.json();
    }

    async function run() {
      let page;
      try {
        page = await loadPage();
      } catch (e) {
        if (e && e.status === 429) {
          if (opts.onFallback) opts.onFallback("rate_limited");
          return setState("fallback", { reason: "rate_limited" });
        }
        if (!running) return;
        return setState("error", { message: String((e && e.message) || e) });
      }
      if (!running) return; // stopped while the page was loading
      emit(parser.parseActions(hook.initialChatActionsOf(page.data)));
      let next = initialContinuation(page.data);
      let rateLimited = 0;
      let failures = 0;
      setState("running");
      while (running && next) {
        let json;
        try {
          json = await poll(page.cfg, next.token);
          rateLimited = 0;
          failures = 0;
        } catch (e) {
          if (e && e.status === 429) {
            rateLimited += 1;
            if (rateLimited >= 2) {
              running = false;
              if (opts.onFallback) opts.onFallback("rate_limited");
              return setState("fallback", { reason: "rate_limited" });
            }
            await sleep(RATE_LIMIT_DELAY);
            continue;
          }
          failures += 1;
          if (failures >= 3) {
            running = false;
            return setState("error", { message: String((e && e.message) || e) });
          }
          await sleep(DEFAULT_DELAY);
          continue;
        }
        emit(parser.parseActions(hook.chatActionsOf(json)));
        const cont = json && json.continuationContents && json.continuationContents.liveChatContinuation;
        next = pickContinuation(cont && cont.continuations);
        if (next && running) await sleep(clampDelay(next.timeoutMs));
      }
      if (running) {
        running = false;
        setState("ended");
      }
    }

    return {
      /** Starts polling; resolves when it stopped, ended or failed. Calling it twice does nothing. */
      start() {
        if (running) return Promise.resolve();
        running = true;
        count = 0;
        setState("connecting");
        return run();
      },
      stop() {
        running = false;
        setState("stopped");
      },
      status: () => ({ state, count, videoId: opts.videoId }),
    };
  }

  const api = { BASE, clampDelay, pickContinuation, initialContinuation, create };
  root.IngestYtLivePoller = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);