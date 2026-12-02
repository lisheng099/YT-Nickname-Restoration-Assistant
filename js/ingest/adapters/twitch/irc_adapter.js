/* irc_adapter.js - Twitch chat over the anonymous IRC WebSocket. No account, no OAuth, no extra permission.
 *
 * Connects to wss://irc-ws.chat.twitch.tv:443 as a read-only "justinfan" user, asks for the IRCv3 tags and
 * commands capabilities, joins one channel and turns PRIVMSG / USERNOTICE lines into raw message objects that
 * IngestSchema.normalizeMessage() accepts (platform "twitch").
 *
 *   parseIrcLine(line)     one IRC line -> { tags, prefix, command, params, trailing } (null when empty/too long)
 *   toRawMessages(parsed)  PRIVMSG / USERNOTICE -> raw messages (chat, bits, sub, resub, gifts, raids)
 *   create(options)        the connection: heartbeat, RECONNECT, backoff 2s, 4s, 8s, 30s, rejoin
 *
 * The WebSocket class and the timers are injected, so everything runs in Node tests without a network.
 */
(function (root) {
  const URL = "wss://irc-ws.chat.twitch.tv:443";
  const MAX_LINE = 8192;
  const BACKOFF_MS = [2000, 4000, 8000, 30000];
  const CHANNEL = /^[a-z0-9_]{1,25}$/;

  function unescapeTag(value) {
    return String(value).replace(/\\(.)/g, (m, c) => (c === ":" ? ";" : c === "s" ? " " : c === "r" ? "\r" : c === "n" ? "\n" : c === "\\" ? "\\" : c));
  }

  /** One IRC line (without the line break) as { tags, prefix, command, params, trailing }, or null. */
  function parseIrcLine(line) {
    if (typeof line !== "string") return null;
    let s = line.replace(/[\r\n]+$/, "");
    if (!s || s.length > MAX_LINE) return null;
    const tags = {};
    if (s[0] === "@") {
      const end = s.indexOf(" ");
      if (end < 0) return null;
      for (const part of s.slice(1, end).split(";")) {
        const eq = part.indexOf("=");
        if (eq < 0) tags[part] = "";
        else tags[part.slice(0, eq)] = unescapeTag(part.slice(eq + 1));
      }
      s = s.slice(end + 1).replace(/^ +/, "");
    }
    let prefix = "";
    if (s[0] === ":") {
      const end = s.indexOf(" ");
      if (end < 0) return null;
      prefix = s.slice(1, end);
      s = s.slice(end + 1).replace(/^ +/, "");
    }
    let trailing = null;
    const t = s.indexOf(" :");
    if (t >= 0) {
      trailing = s.slice(t + 2);
      s = s.slice(0, t);
    }
    const parts = s.split(" ").filter(Boolean);
    const command = parts.shift();
    if (!command) return null;
    return { tags, prefix, command, params: parts, trailing };
  }

  function loginOf(prefix) {
    const bang = prefix.indexOf("!");
    return bang > 0 ? prefix.slice(0, bang) : "";
  }

  /** "subscriber/12" in badge-info -> 12; "" when absent. */
  function subscriberMonths(tags) {
    for (const part of String(tags["badge-info"] || "").split(",")) {
      const [name, n] = part.split("/");
      if ((name === "subscriber" || name === "founder") && Number(n) >= 0) return Number(n);
    }
    return 0;
  }

  function hasBadge(tags, names) {
    return String(tags.badges || "")
      .split(",")
      .some((b) => names.includes(b.split("/")[0]));
  }

  /** badges tag -> "owner" (broadcaster), "moderator", "member" (subscriber / founder) or "". */
  function authorTypeOf(tags) {
    if (hasBadge(tags, ["broadcaster"])) return "owner";
    if (hasBadge(tags, ["moderator"])) return "moderator";
    if (hasBadge(tags, ["subscriber", "founder"])) return "member";
    return "";
  }

  /** emotes tag "25:0-4,12-16/1902:6-10" -> [{ url, alt }] (one entry per emote id) using Twitch's own CDN. */
  function emoteImages(tags, text) {
    const out = [];
    for (const group of String(tags.emotes || "").split("/")) {
      const [id, ranges] = group.split(":");
      if (!id || !/^[A-Za-z0-9_]+$/.test(id) || !ranges) continue;
      const first = ranges.split(",")[0].split("-");
      const alt = Array.from(text).slice(Number(first[0]), Number(first[1]) + 1).join("");
      out.push({ url: `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/1.0`, alt });
    }
    return out;
  }

  function timestampOf(tags) {
    const ms = Number(tags["tmi-sent-ts"]);
    return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
  }

  function base(parsed, kind) {
    const tags = parsed.tags;
    return {
      platform: "twitch",
      id: tags.id || "",
      authorId: tags["user-id"] || "",
      authorName: tags["display-name"] || tags.login || loginOf(parsed.prefix),
      authorHandle: tags.login || loginOf(parsed.prefix) || null,
      broadcasterId: tags["room-id"] || null,
      kind,
      authorType: authorTypeOf(tags),
      isMember: hasBadge(tags, ["subscriber", "founder"]),
      memberMonths: subscriberMonths(tags),
      timestamp: timestampOf(tags),
    };
  }

  /** Raw messages for one parsed line; [] for everything that is not a chat line or a sub / gift / raid notice. */
  function toRawMessages(parsed) {
    if (!parsed) return [];
    if (parsed.command === "PRIVMSG") {
      let text = parsed.trailing || "";
      const action = /^\u0001ACTION (.*?)\u0001?$/.exec(text);
      if (action) text = action[1];
      const bits = Number(parsed.tags.bits) || 0;
      const msg = base(parsed, bits > 0 ? "bits" : "text");
      msg.message = text;
      msg.amount = bits;
      msg.images = emoteImages(parsed.tags, text);
      return msg.authorId ? [msg] : [];
    }
    if (parsed.command === "USERNOTICE") {
      const tags = parsed.tags;
      const id = tags["msg-id"];
      const system = tags["system-msg"] || "";
      const user = parsed.trailing || "";
      const text = user ? `${system} ${user}`.trim() : system;
      if (id === "sub" || id === "resub") {
        const msg = base(parsed, "sub");
        msg.message = text;
        msg.isMember = true;
        msg.memberMonths = Number(tags["msg-param-cumulative-months"]) || msg.memberMonths || 1;
        return msg.authorId ? [msg] : [];
      }
      if (id === "subgift" || id === "anonsubgift" || id === "submysterygift") {
        const msg = base(parsed, "subgift");
        msg.message = text;
        msg.amount = id === "submysterygift" ? Number(tags["msg-param-mass-gift-count"]) || 0 : 1;
        if (!msg.authorId) msg.authorId = "anonymous";
        return [msg];
      }
      if (id === "raid") {
        const msg = base(parsed, "raid");
        msg.message = text;
        msg.amount = Number(tags["msg-param-viewerCount"]) || 0;
        return msg.authorId ? [msg] : [];
      }
    }
    return [];
  }

  /**
   * The connection. Options: channel (required), onMessage(raw), onStatus({ state, attempt }), WebSocketImpl,
   * setTimer, clearTimer, random, normalize(raw) (defaults to IngestSchema.normalizeMessage when loaded).
   * States: "connecting", "open" (joined), "reconnecting", "stopped".
   */
  function create(options) {
    const opts = options || {};
    const channel = String(opts.channel || "").trim().replace(/^#/, "").toLowerCase();
    if (!CHANNEL.test(channel)) throw new Error("invalid Twitch channel name");
    const WS = opts.WebSocketImpl || (typeof WebSocket !== "undefined" ? WebSocket : null);
    if (!WS) throw new Error("no WebSocket available");
    const setT = opts.setTimer || setTimeout;
    const clearT = opts.clearTimer || clearTimeout;
    const random = opts.random || Math.random;
    const schema = root.IngestSchema || (typeof require !== "undefined" ? require("../../core/schema.js") : null);
    const normalize = opts.normalize || (schema ? schema.normalizeMessage : (m) => m);
    let socket = null;
    let stopped = false;
    let attempt = 0;
    let timer = null;
    let state = "stopped";

    function setState(next) {
      state = next;
      if (opts.onStatus) opts.onStatus({ state, attempt });
    }

    function send(line) {
      try {
        if (socket && socket.readyState === 1) socket.send(line + "\r\n");
      } catch (e) {
        // a broken socket closes by itself and the reconnect logic takes over
      }
    }

    function scheduleReconnect() {
      if (stopped) return;
      const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
      attempt += 1;
      setState("reconnecting");
      timer = setT(connect, delay);
    }

    function handleLine(line) {
      const parsed = parseIrcLine(line);
      if (!parsed) return;
      if (parsed.command === "PING") return send(`PONG :${parsed.trailing || "tmi.twitch.tv"}`);
      if (parsed.command === "RECONNECT") {
        try {
          socket.close();
        } catch (e) {
          // closing a dead socket is fine
        }
        return;
      }
      if (parsed.command === "001" || parsed.command === "ROOMSTATE") {
        if (state !== "open") {
          attempt = 0;
          setState("open");
        }
        if (parsed.command === "ROOMSTATE" && parsed.tags && parsed.tags["room-id"] && opts.onRoomState) {
          opts.onRoomState({ broadcasterId: parsed.tags["room-id"], login: channel });
        }
        return;
      }
      for (const raw of toRawMessages(parsed)) {
        const msg = normalize(raw);
        if (msg && opts.onMessage) opts.onMessage(msg);
      }
    }

    function connect() {
      timer = null;
      if (stopped) return;
      setState("connecting");
      try {
        socket = new WS(URL);
      } catch (e) {
        return scheduleReconnect();
      }
      const mine = socket; // callbacks of an older socket (after stop / start) are ignored
      socket.onopen = () => {
        if (socket !== mine) return;
        send("CAP REQ :twitch.tv/tags twitch.tv/commands");
        send("PASS SCHMOOZE");
        send(`NICK justinfan${10000 + Math.floor(random() * 80000)}`);
        send(`JOIN #${channel}`);
      };
      socket.onmessage = (event) => {
        if (socket !== mine) return;
        const data = typeof event.data === "string" ? event.data : "";
        for (const line of data.split("\r\n")) if (line) handleLine(line);
      };
      socket.onclose = () => {
        if (socket !== mine) return;
        socket = null;
        scheduleReconnect();
      };
      socket.onerror = () => {};
    }

    return {
      start() {
        if (!stopped && (socket || timer)) return;
        stopped = false;
        attempt = 0;
        connect();
      },
      stop() {
        stopped = true;
        if (timer) clearT(timer);
        timer = null;
        if (socket) {
          try {
            socket.close();
          } catch (e) {
            // already closed
          }
          socket = null;
        }
        setState("stopped");
      },
      status: () => ({ state, attempt, channel }),
    };
  }

  const api = { URL, BACKOFF_MS, parseIrcLine, toRawMessages, create };
  root.IngestTwitch = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : self);