/* comment_main.js - page (MAIN) world half of the comment channel-id feed. Watch pages, Shorts, posts.
 *
 * Hooks fetch, reads the comment authors out of /youtubei/v1/next responses and posts { handle, channelId }
 * pairs to the extension's content script (comment_content.js) with window.postMessage. Nothing is requested
 * from YouTube and nothing leaves the browser here.
 * Load order (manifest): core/schema.js is not needed, adapters/yt/fetch_interceptor.js, this file.
 */
(function () {
  if (typeof window === "undefined" || typeof location === "undefined") return;
  if (window.__smIngestComments) return;
  if (!window.IngestYtFetch) return;
  window.__smIngestComments = true;

  window.IngestYtFetch.install(window, {
    onCandidates(list) {
      const pairs = [];
      for (const c of list) if (c.handle && c.channelId) pairs.push({ handle: c.handle, channelId: c.channelId });
      if (pairs.length) window.postMessage({ source: "sm-ingest", type: "yt-channel-pairs", pairs }, location.origin);
    },
  });
})();
