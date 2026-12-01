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
    const getText = async (path) => {
      const res = await doFetch(base + path, { credentials: "include" });
      if (!res.ok) throw new Error(`YouTube 回應 ${res.status}`);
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
        ? "讀不到影片頁面的資料"
        : play && play[1] !== "OK"
          ? `影片目前無法播放（${play[1]}${play[2] ? `：${play[2]}` : ""}）`
          : "YouTube 沒有提供這部影片的聊天室（影片頁和 next 都沒有）：可能這場直播關閉了聊天室或聊天重播，或直播結束後重播還在處理中";
      throw new Error(`讀不到聊天重播：${why}。`);
    }
    if (!chat.isReplay) throw new Error("這是直播中的聊天室或聊天重播尚未產生，請直播結束後再試，直播中請用自動上傳。");

    const html = await getText(`/live_chat_replay?continuation=${encodeURIComponent(chat.token)}`);
    const cfg = P.extractConfig(html);
    const first = P.extractInitialData(html);
    const live = first && P.findKey(first, "liveChatContinuation");
    if (!cfg.apiKey || !cfg.clientVersion || !live) {
      const missing = [!cfg.apiKey && "API 金鑰", !cfg.clientVersion && "用戶端版本", !first && "頁面資料", first && !live && "聊天內容"].filter(Boolean);
      throw new Error(`讀不到聊天重播頁面（缺少：${missing.join("、")}），YouTube 的頁面可能已變動。`);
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
      if (!res.ok) throw new Error(`讀取聊天重播時 YouTube 回應 ${res.status}`);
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