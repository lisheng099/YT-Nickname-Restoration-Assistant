/* replay_poller.js - read a finished video's chat replay slice by slice from YouTube's own web endpoints.
 *
 * Moved out of extension/js/cloud/replay_fetch.js so the same reader serves any page: it needs only fetch (with
 * the browser's YouTube cookies), the parser (SmReplayParse) and a wait function. The messages come out in the
 * parser's upload shape; IngestSchema.fromReplayMessage turns them into UnifiedChatMessage when needed.
 *
 *   readReplay(videoId, beforeStart, deps)   async generator of message arrays, oldest first.
 *     beforeStart(owner, cfg) runs once the replay is known to exist (owner = { channelId, handle, name }) and
 *     may throw to stop before anything is read.
 *     deps: { parser, fetchImpl, wait, hl, base, maxPages }
 */
(function (root) {
  const MAX_PAGES = 6000;

  async function* readReplay(videoId, beforeStart, deps) {
    const d = deps || {};
    const P = d.parser || root.SmReplayParse;
    const doFetch = d.fetchImpl || fetch;
    const wait = d.wait || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const base = d.base || "";
    const maxPages = d.maxPages || MAX_PAGES;
    const clientContext = (cfg) => ({ client: { clientName: "WEB", clientVersion: cfg.clientVersion, hl: d.hl || "en" } });
    // user-facing errors go through the page's I18n when it is loaded (content scripts); the key otherwise
    const tr = (key, params) => (typeof I18n !== "undefined" && I18n ? I18n.t(key, params) : key);
    const getText = async (path) => {
      const res = await doFetch(base + path, { credentials: "include" });
      if (!res.ok) throw new Error(tr("rf_yt_status", { status: res.status }));
      return res.text();
    };

    const watchHtml = await getText(`/watch?v=${videoId}`);
    const watch = P.extractInitialData(watchHtml);
    let chat = watch && P.chatContinuation(watch);
    let ownerData = watch;
    if (!chat) {
      // the watch page does not always carry the chat panel (it can come later from the same "next" call the
      // page makes when it opens a video in place); ask that call before giving up
      const cfg0 = P.extractConfig(watchHtml);
      if (cfg0.apiKey && cfg0.clientVersion) {
        const res = await doFetch(`${base}/youtubei/v1/next?key=${cfg0.apiKey}&prettyPrint=false`, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ context: clientContext(cfg0), videoId }),
        }).catch(() => null);
        const next = res && res.ok ? await res.json().catch(() => null) : null;
        if (next) {
          chat = P.chatContinuation(next);
          if (!watch || !P.ownerChannelId(watch)) ownerData = next;
        }
      }
    }
    const owner = ownerData && { channelId: P.ownerChannelId(ownerData), handle: P.ownerHandle(ownerData), name: P.ownerName(ownerData) };
    if (!chat) {
      const play = /"playabilityStatus":\{"status":"([A-Z_]+)"(?:,"reason":"([^"]{0,200})")?/.exec(watchHtml);
      const why = !watch
        ? tr("rp_no_watch_data")
        : play && play[1] !== "OK"
          ? tr("rp_unplayable", { status: play[2] ? `${play[1]}: ${play[2]}` : play[1] })
          : tr("rp_no_chat_panel");
      throw new Error(tr("rp_no_replay", { why }));
    }
    if (!chat.isReplay) throw new Error(tr("rp_live_not_replay"));

    const html = await getText(`/live_chat_replay?continuation=${encodeURIComponent(chat.token)}`);
    const cfg = P.extractConfig(html);
    const first = P.extractInitialData(html);
    const live = first && P.findKey(first, "liveChatContinuation");
    if (!cfg.apiKey || !cfg.clientVersion || !live) {
      // field codes, not text: the caller maps each code to an i18n key (replay_field_<code>)
      const missing = [!cfg.apiKey && "apiKey", !cfg.clientVersion && "clientVersion", !first && "page", first && !live && "chat"].filter(Boolean);
      const err = new Error(`replay page unreadable (missing: ${missing.join(", ")})`);
      err.code = "replay_page_unreadable";
      err.missing = missing;
      throw err;
    }

    if (beforeStart) await beforeStart(owner, cfg);

    yield P.parseActions(live.actions);
    let token = P.nextContinuation(live, true);
    const seen = new Set();
    for (let pages = 0; token && !seen.has(token) && pages < maxPages; pages++) {
      seen.add(token);
      await wait(120);
      const res = await doFetch(`${base}/youtubei/v1/live_chat/get_live_chat_replay?key=${cfg.apiKey}&prettyPrint=false`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          context: clientContext(cfg),
          continuation: token,
          currentPlayerState: { playerOffsetMs: "0" },
        }),
      });
      if (!res.ok) throw new Error(tr("rp_replay_status", { status: res.status }));
      const body = await res.json();
      const slice = body && body.continuationContents && body.continuationContents.liveChatContinuation;
      if (!slice) break;
      yield P.parseActions(slice.actions);
      token = P.nextContinuation(slice, false);
    }
  }

  const api = { MAX_PAGES, readReplay };
  root.IngestYtReplay = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);