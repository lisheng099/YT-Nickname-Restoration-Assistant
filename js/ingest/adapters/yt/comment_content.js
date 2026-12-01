/* comment_content.js - extension (isolated) world half of the comment channel-id feed.
 *
 * Receives the { handle, channelId } pairs comment_main.js posts and keeps them in IngestKnown, which
 * NameTarget.channelIdOf() consults for comment authors whose link only has an @handle.
 * The page can post messages too, so every pair is re-validated by IngestKnownChannels.add() (UC id shape,
 * @handle shape) and the index is size-bounded. A wrong pair can only mislabel a viewer on the page that sent it.
 * Load order (manifest): adapters/yt/known_channels.js, this file; both before name_target.js is used.
 */
(function (root) {
  if (typeof window === "undefined" || !root.IngestKnownChannels) return;
  if (root.IngestKnown) return;
  const known = root.IngestKnownChannels.createKnownChannels();
  root.IngestKnown = known;
  window.addEventListener("message", (event) => {
    const data = event.data;
    if (event.source !== window || !data || data.source !== "sm-ingest" || data.type !== "yt-channel-pairs") return;
    if (!Array.isArray(data.pairs)) return;
    const fresh = [];
    for (const p of data.pairs.slice(0, 200)) if (p && known.add(p.handle, p.channelId)) fresh.push(p.handle);
    // DataBridge warms its name cache for these before the comments are rendered (adapters/yt/prefetch.js)
    if (fresh.length) window.dispatchEvent(new CustomEvent("sm-ingest-known", { detail: fresh }));
  });
})(typeof globalThis !== "undefined" ? globalThis : self);
