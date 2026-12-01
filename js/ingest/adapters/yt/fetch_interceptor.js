/* fetch_interceptor.js - reads the responses YouTube's own page already fetched. No extra requests are made.
 *
 * Runs in the page (MAIN) world. install() wraps window.fetch; for the URLs below it clones the response, reads
 * the JSON and hands the useful parts to callbacks. The page always gets the original response back, and any
 * error in our code is swallowed so a YouTube change can never break the page.
 *
 *   /youtubei/v1/live_chat/get_live_chat         live chat batches      -> onChat(messages)
 *   /youtubei/v1/live_chat/get_live_chat_replay  chat replay batches    -> onChat(messages)
 *   /youtubei/v1/next                            comments, replies,     -> onCandidates(candidates)
 *                                                Shorts comments, community post comments
 *
 * Pure parsing helpers are exported so they can be tested in Node against fixtures/yt_*.json.
 * Chat messages come out of the existing replay parser (injected as parseActions) in its upload shape;
 * IngestSchema.fromReplayMessage turns them into UnifiedChatMessage when a consumer wants that.
 */
(function (root) {
  const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
  const HANDLE = /^@[^\s/?#&,]{1,60}$/;

  /** "live_chat" | "next" | null for a request URL; only youtube.com paths count. */
  function classifyUrl(url) {
    let u;
    try {
      u = new URL(String(url), "https://www.youtube.com");
    } catch (e) {
      return null;
    }
    if (u.hostname !== "www.youtube.com" && u.hostname !== "youtube.com") return null;
    if (/^\/youtubei\/v1\/live_chat\/get_live_chat(?:_replay)?$/.test(u.pathname)) return "live_chat";
    if (u.pathname === "/youtubei/v1/next") return "next";
    return null;
  }

  /** The actions array of a get_live_chat / get_live_chat_replay response (empty when absent). */
  function chatActionsOf(json) {
    const c = json && json.continuationContents && json.continuationContents.liveChatContinuation;
    return c && Array.isArray(c.actions) ? c.actions : [];
  }

  /** The first batch of a live chat frame: ytInitialData.contents.liveChatRenderer.actions. */
  function initialChatActionsOf(initialData) {
    const r = initialData && initialData.contents && initialData.contents.liveChatRenderer;
    return r && Array.isArray(r.actions) ? r.actions : [];
  }

  function firstDeep(node, name, depth) {
    if (!node || typeof node !== "object" || depth > 8) return null;
    if (!Array.isArray(node) && Object.prototype.hasOwnProperty.call(node, name)) return node[name];
    for (const v of Array.isArray(node) ? node : Object.values(node)) {
      const found = firstDeep(v, name, depth + 1);
      if (found !== null && found !== undefined) return found;
    }
    return null;
  }

  function handleFromUrl(url) {
    const m = typeof url === "string" ? /^(?:https?:\/\/(?:www\.)?youtube\.com)?\/(@[^/?#]+)/.exec(url) : null;
    if (!m) return null;
    try {
      return decodeURIComponent(m[1]);
    } catch (e) {
      return m[1];
    }
  }

  /**
   * Comment authors of a /next response: [{ platform, id, name, handle, channelId, commentId }].
   * Comments live in frameworkUpdates.entityBatchUpdate.mutations[].payload.commentEntityPayload.
   * Entries without a valid UC channel id are dropped. Duplicate authors in one response are merged.
   */
  function commentAuthorsOf(json) {
    const mutations =
      (json && json.frameworkUpdates && json.frameworkUpdates.entityBatchUpdate && json.frameworkUpdates.entityBatchUpdate.mutations) ||
      [];
    const seen = new Map();
    for (const mutation of Array.isArray(mutations) ? mutations : []) {
      const payload = mutation && mutation.payload && mutation.payload.commentEntityPayload;
      const author = payload && payload.author;
      if (!author || typeof author !== "object") continue;
      let channelId = typeof author.channelId === "string" ? author.channelId : "";
      if (!CHANNEL_ID.test(channelId)) {
        const browseId = firstDeep(author, "browseId", 0);
        channelId = typeof browseId === "string" ? browseId : "";
      }
      if (!CHANNEL_ID.test(channelId) || seen.has(channelId)) continue;
      let handle = typeof author.displayName === "string" && HANDLE.test(author.displayName.trim()) ? author.displayName.trim() : null;
      if (!handle) {
        const canonical = firstDeep(author, "canonicalBaseUrl", 0);
        const webUrl = firstDeep(author, "url", 0);
        handle = handleFromUrl(canonical) || handleFromUrl(webUrl);
        if (handle && !HANDLE.test(handle)) handle = null;
      }
      seen.set(channelId, {
        platform: "youtube",
        id: channelId,
        name: typeof author.displayName === "string" ? author.displayName.trim().slice(0, 100) : "",
        handle,
        channelId,
        commentId: payload.properties && typeof payload.properties.commentId === "string" ? payload.properties.commentId : null,
      });
    }
    return [...seen.values()];
  }

  /**
   * Wraps target.fetch. Options:
   *   parseActions(actions) -> messages    required for chat (SmReplayParse.parseActions)
   *   onChat(messages, { replay })         called with every non-empty chat batch
   *   onCandidates(list)                   called with every non-empty comment author list
   *   onError(error)                       parse errors (never thrown to the page)
   * Returns { stats(), uninstall() }; stats() counts hits so a caller can tell the hook has gone quiet.
   */
  function install(target, options) {
    const opts = options || {};
    if (!target || typeof target.fetch !== "function") return null;
    const original = target.fetch;
    const counters = { chatBatches: 0, chatMessages: 0, commentBatches: 0, candidates: 0, errors: 0, lastChatAt: 0 };

    function handle(kind, url, json) {
      if (kind === "live_chat") {
        const actions = chatActionsOf(json);
        if (!actions.length || typeof opts.parseActions !== "function") return;
        const messages = opts.parseActions(actions);
        if (!messages.length) return;
        counters.chatBatches++;
        counters.chatMessages += messages.length;
        counters.lastChatAt = Date.now();
        if (opts.onChat) opts.onChat(messages, { replay: /get_live_chat_replay/.test(String(url)) });
      } else if (kind === "next") {
        const list = commentAuthorsOf(json);
        if (!list.length) return;
        counters.commentBatches++;
        counters.candidates += list.length;
        if (opts.onCandidates) opts.onCandidates(list);
      }
    }

    function wrapped(input, init) {
      const result = original.apply(this, arguments);
      let kind = null;
      let url = "";
      try {
        url = typeof input === "string" ? input : (input && input.url) || String(input);
        kind = classifyUrl(url);
      } catch (e) {
        kind = null;
      }
      if (kind) {
        Promise.resolve(result)
          .then((res) => (res && res.ok && typeof res.clone === "function" ? res.clone().json() : null))
          .then((json) => {
            if (json) handle(kind, url, json);
          })
          .catch((e) => {
            counters.errors++;
            if (opts.onError) opts.onError(e);
          });
      }
      return result;
    }

    target.fetch = wrapped;
    return {
      stats: () => ({ ...counters }),
      uninstall() {
        if (target.fetch === wrapped) target.fetch = original;
      },
    };
  }

  const api = { classifyUrl, chatActionsOf, initialChatActionsOf, commentAuthorsOf, install };
  root.IngestYtFetch = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
