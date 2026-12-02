/* multichat.js - Viewer extension read-only N-channel multi-chat (YouTube Route C + Twitch anonymous IRC)
 * with top-right collapsible FAB, local nickname restoration, and one-click jump to native chat input.
 */
(() => {
  "use strict";

  const MS = window.SmMultiChatSources;
  const $ = (id) => document.getElementById(id);
  const t = (k, p) => (window.I18n ? window.I18n.t(k, p) : k);

  if (!MS || !$("sourceList") || !$("msgList")) return;

  const WATCH_KEY = "sm_viewer_yt_watch";
  const STORE_KEY = "sm_viewer_multichat_channels";
  const MAX_MESSAGES = 400;
  const HEARTBEAT_MS = 10000;

  let channels = MS.defaultChannels();
  let runtimes = new Map(); // slotId -> { platform, state, videoId?, login?, windowId?, color, label, stop() }
  let filterSlot = "all";
  let watchTimer = null;
  let panelOpen = true;
  let localNicks = new Map(); // lowercase author/handle -> customNickname

  function loadLocalNotes() {
    if (!chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get(null, (all) => {
      if (chrome.runtime.lastError || !all) return;
      const next = new Map();
      for (const [k, v] of Object.entries(all)) {
        if (!v || typeof v !== "object") continue;
        if (k.startsWith("local_notes_") || k === "local_notes") {
          for (const [id, rec] of Object.entries(v)) {
            if (rec && typeof rec === "object" && rec.customNickname) {
              next.set(String(id).toLowerCase(), String(rec.customNickname));
              if (rec.displayName) next.set(String(rec.displayName).toLowerCase(), String(rec.customNickname));
            }
          }
        }
      }
      localNicks = next;
    });
  }

  function setPanelOpen(open) {
    panelOpen = !!open;
    $("settingsPanel").hidden = !panelOpen;
    $("settingsFab").setAttribute("aria-expanded", String(panelOpen));
    $("settingsFabText").textContent = t(panelOpen ? "vmc_fab_close" : "vmc_fab_open");
  }

  function updateFabCount() {
    let n = 0;
    for (const rt of runtimes.values()) {
      if (rt.state === "running" || rt.state === "open") n += 1;
    }
    const badge = $("settingsFabCount");
    badge.hidden = n === 0;
    badge.textContent = String(n);
  }

  $("settingsFab").addEventListener("click", () => setPanelOpen(!panelOpen));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && panelOpen) setPanelOpen(false);
  });

  function persistChannels() {
    try {
      chrome.storage.local.set({ [STORE_KEY]: channels });
    } catch {
      /* ignore */
    }
  }

  function syncWatchHeartbeat() {
    const vids = [];
    for (const rt of runtimes.values()) {
      if (rt.platform === "youtube" && rt.videoId) vids.push(rt.videoId);
    }
    if (vids.length === 0) {
      if (watchTimer) {
        clearInterval(watchTimer);
        watchTimer = null;
      }
      try {
        chrome.storage.local.remove(WATCH_KEY);
      } catch {
        /* ignore */
      }
      return;
    }
    const write = () => {
      try {
        chrome.storage.local.set({ [WATCH_KEY]: { videoIds: vids, at: Date.now() } });
      } catch {
        /* ignore */
      }
    };
    write();
    if (!watchTimer) watchTimer = setInterval(write, HEARTBEAT_MS);
  }

  function extractYtVideoId(raw) {
    const s = String(raw || "").trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    try {
      const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
      const v = u.searchParams.get("v");
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/^\/(?:live|shorts|embed)\/([A-Za-z0-9_-]{11})/);
      if (m) return m[1];
      if (u.hostname.toLowerCase() === "youtu.be") {
        const id = u.pathname.replace(/^\/+/, "").split("/")[0];
        if (/^[A-Za-z0-9_-]{11}$/.test(id)) return id;
      }
    } catch {
      /* ignore */
    }
    return null;
  }

  function extractTwitchLogin(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    if (/^https?:\/\//i.test(s) || /twitch\.tv/i.test(s)) {
      try {
        const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
        const seg = u.pathname.replace(/^\/+/, "").split("/")[0];
        if (seg && /^[a-z0-9_]{1,25}$/i.test(seg)) return seg.toLowerCase();
      } catch {
        return null;
      }
    }
    const clean = s.replace(/^[@#]/, "").toLowerCase();
    return /^[a-z0-9_]{1,25}$/.test(clean) ? clean : null;
  }

  function openNativeChat(slotId) {
    const rt = runtimes.get(slotId);
    if (!rt) return;
    if (rt.windowId !== null && rt.windowId !== undefined && chrome.windows) {
      chrome.windows.update(rt.windowId, { focused: true }, () => {
        if (!chrome.runtime.lastError) return;
        const url = MS.nativeChatUrl(rt.platform, rt.platform === "youtube" ? rt.videoId : rt.login);
        if (url) chrome.windows.create({ url, type: "popup", width: 420, height: 640 });
      });
      return;
    }
    const url = MS.nativeChatUrl(rt.platform, rt.platform === "youtube" ? rt.videoId : rt.login);
    if (!url) return;
    chrome.windows.create({ url, type: "popup", width: 420, height: 640 }, (w) => {
      void chrome.runtime.lastError;
      if (w && typeof w.id === "number") rt.windowId = w.id;
    });
  }

  function appendMessage(slotId, msg) {
    const rt = runtimes.get(slotId);
    if (!rt) return;
    $("emptyState").hidden = true;
    const list = $("msgList");
    const li = document.createElement("li");
    li.className = "vmc-msg";
    li.dataset.slotId = slotId;
    if (msg.isPaid) li.dataset.paid = "1";
    if (filterSlot !== "all" && filterSlot !== slotId) li.hidden = true;

    const tag = document.createElement("span");
    tag.className = "vmc-tag";
    tag.style.background = rt.color;
    tag.textContent = rt.label;
    li.appendChild(tag);

    const author = document.createElement("span");
    author.className = "vmc-author";
    const name = msg.authorName || "";
    author.textContent = name;
    li.appendChild(author);

    const nick = localNicks.get(name.toLowerCase()) || (msg.authorHandle ? localNicks.get(String(msg.authorHandle).toLowerCase()) : "");
    if (nick && nick !== name) {
      const nickEl = document.createElement("span");
      nickEl.className = "vmc-nick";
      nickEl.textContent = `(${nick})`;
      li.appendChild(nickEl);
    }

    if (msg.amountText) {
      const amt = document.createElement("span");
      amt.className = "vmc-amount";
      amt.textContent = msg.amountText;
      li.appendChild(amt);
    }

    const body = document.createElement("span");
    body.textContent = msg.message || "";
    li.appendChild(body);

    const nearBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
    list.appendChild(li);
    while (list.children.length > MAX_MESSAGES) list.firstElementChild.remove();
    if (nearBottom) window.scrollTo(0, document.body.scrollHeight);
  }

  function disconnectSlot(slotId) {
    const rt = runtimes.get(slotId);
    if (!rt) return;
    if (rt.stop) {
      try {
        rt.stop();
      } catch {
        /* ignore */
      }
    }
    runtimes.delete(slotId);
    syncWatchHeartbeat();
    updateFabCount();
    renderAll();
  }

  function connectSlot(slotId) {
    const idx = channels.findIndex((c) => c.id === slotId);
    if (idx < 0) return;
    const slot = channels[idx];
    const raw = String(slot.input || "").trim();
    if (!raw) return;
    disconnectSlot(slotId);
    const platform = MS.resolvePlatform(slot);
    const color = MS.slotColor(idx);

    if (platform === "twitch") {
      const login = extractTwitchLogin(raw);
      if (!login) return;
      const adapter = window.IngestTwitchIrc.create({
        channel: login,
        onMessages: (msgs) => {
          for (const m of msgs) {
            appendMessage(slot.id, {
              authorName: m.authorName || m.authorHandle || "",
              authorHandle: m.authorHandle || "",
              message: m.message || "",
              amountText: m.amountText || "",
              isPaid: !!m.isPaid,
            });
          }
        },
        onStatus: (s) => {
          rt.state = s.state;
          updateFabCount();
          renderAll();
        },
      });
      const rt = {
        platform: "twitch",
        state: "connecting",
        login,
        windowId: null,
        color,
        label: `TW:${login}`,
        stop() {
          adapter.stop();
        },
      };
      runtimes.set(slot.id, rt);
      adapter.start();
    } else {
      // YouTube Route C: open live_chat popout window & relay messages via multichat_relay.js (zero extra permissions)
      const videoId = extractYtVideoId(raw);
      if (!videoId) return;
      const rt = {
        platform: "youtube",
        state: "connecting",
        videoId,
        windowId: null,
        color,
        label: `YT:${videoId.slice(0, 6)}`,
        stop() {
          if (rt.windowId !== null && chrome.windows) {
            chrome.windows.remove(rt.windowId, () => void chrome.runtime.lastError);
            rt.windowId = null;
          }
        },
      };
      runtimes.set(slot.id, rt);
      syncWatchHeartbeat();
      const url = MS.nativeChatUrl("youtube", videoId);
      chrome.windows.create({ url, type: "popup", width: 420, height: 640 }, (w) => {
        void chrome.runtime.lastError;
        if (!w || typeof w.id !== "number") {
          rt.state = "error";
        } else {
          rt.windowId = w.id;
        }
        updateFabCount();
        renderAll();
      });
    }
    persistChannels();
    renderAll();
  }

  if (chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || !msg.videoId) return;
      if (msg.type === "SM_VIEWER_YT_READY" || msg.type === "SM_VIEWER_YT_MESSAGES") {
        for (const [slotId, rt] of runtimes.entries()) {
          if (rt.platform === "youtube" && rt.videoId === msg.videoId) {
            if (rt.state !== "running") {
              rt.state = "running";
              updateFabCount();
              renderAll();
            }
            if (msg.type === "SM_VIEWER_YT_MESSAGES" && Array.isArray(msg.messages)) {
              for (const m of msg.messages) appendMessage(slotId, m);
            }
          }
        }
      }
    });
  }

  function renderFilter() {
    const sel = $("channelFilter");
    sel.textContent = "";
    const optAll = document.createElement("option");
    optAll.value = "all";
    optAll.textContent = t("vmc_filter_all");
    sel.appendChild(optAll);
    for (const [slotId, rt] of runtimes.entries()) {
      const opt = document.createElement("option");
      opt.value = slotId;
      opt.textContent = rt.label;
      sel.appendChild(opt);
    }
    if (filterSlot !== "all" && !runtimes.has(filterSlot)) filterSlot = "all";
    sel.value = filterSlot;
  }

  function renderNativeBar() {
    const bar = $("nativeBar");
    bar.textContent = "";
    if (runtimes.size === 0) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    for (const [slotId, rt] of runtimes.entries()) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vmc-native-btn";
      const dot = document.createElement("span");
      dot.className = "vmc-dot";
      dot.style.background = rt.color;
      btn.appendChild(dot);
      btn.appendChild(document.createTextNode(`${t("vmc_open_native")} (${rt.label})`));
      btn.addEventListener("click", () => openNativeChat(slotId));
      bar.appendChild(btn);
    }
  }

  function renderSources() {
    const list = $("sourceList");
    list.textContent = "";
    channels.forEach((slot, idx) => {
      const rt = runtimes.get(slot.id);
      const row = document.createElement("form");
      row.className = "vmc-row";
      row.addEventListener("submit", (e) => {
        e.preventDefault();
        if (rt) disconnectSlot(slot.id);
        else connectSlot(slot.id);
      });

      const dot = document.createElement("span");
      dot.className = "vmc-dot";
      dot.style.background = MS.slotColor(idx);
      row.appendChild(dot);

      const sel = document.createElement("select");
      for (const o of [
        { v: "auto", l: t("vmc_platform_auto") },
        { v: "youtube", l: "YouTube" },
        { v: "twitch", l: "Twitch" },
      ]) {
        const opt = document.createElement("option");
        opt.value = o.v;
        opt.textContent = o.l;
        sel.appendChild(opt);
      }
      sel.value = slot.platform;
      sel.addEventListener("change", () => {
        slot.platform = sel.value;
        persistChannels();
      });
      row.appendChild(sel);

      const inp = document.createElement("input");
      inp.type = "text";
      inp.autocomplete = "off";
      inp.placeholder = t("vmc_channel_ph");
      inp.value = slot.input;
      inp.addEventListener("input", () => {
        slot.input = inp.value;
      });
      inp.addEventListener("change", persistChannels);
      row.appendChild(inp);

      const btn = document.createElement("button");
      btn.type = "submit";
      btn.textContent = rt ? t("vmc_disconnect") : t("vmc_connect");
      row.appendChild(btn);

      if (rt) {
        const st = document.createElement("span");
        st.className = "vmc-status";
        st.dataset.state = rt.state || "";
        st.textContent = rt.state === "running" || rt.state === "open" ? t("vmc_connected") : rt.state === "error" ? t("vmc_error") : t("vmc_connecting");
        row.appendChild(st);

        const nativeBtn = document.createElement("button");
        nativeBtn.type = "button";
        nativeBtn.textContent = t("vmc_open_native");
        nativeBtn.addEventListener("click", () => openNativeChat(slot.id));
        row.appendChild(nativeBtn);
      }

      if (channels.length > 1) {
        const rm = document.createElement("button");
        rm.type = "button";
        rm.textContent = t("vmc_remove");
        rm.addEventListener("click", () => {
          disconnectSlot(slot.id);
          channels = channels.filter((c) => c.id !== slot.id);
          persistChannels();
          renderAll();
        });
        row.appendChild(rm);
      }

      list.appendChild(row);
    });
    $("addChannelBtn").disabled = channels.length >= MS.MAX_CHANNELS;
  }

  function renderAll() {
    renderSources();
    renderFilter();
    renderNativeBar();
  }

  $("addChannelBtn").addEventListener("click", () => {
    if (channels.length >= MS.MAX_CHANNELS) return;
    channels.push({ id: `ch${Date.now().toString(36)}`, platform: "auto", input: "", label: "" });
    persistChannels();
    renderAll();
  });

  $("channelFilter").addEventListener("change", () => {
    filterSlot = $("channelFilter").value;
    for (const li of $("msgList").children) {
      li.hidden = filterSlot !== "all" && li.dataset.slotId !== filterSlot;
    }
  });

  $("clearBtn").addEventListener("click", () => {
    $("msgList").textContent = "";
    $("emptyState").hidden = false;
  });

  window.addEventListener("pagehide", () => {
    for (const rt of runtimes.values()) {
      if (rt.stop) {
        try {
          rt.stop();
        } catch {
          /* ignore */
        }
      }
    }
    runtimes.clear();
    syncWatchHeartbeat();
  });

  (async () => {
    if (window.I18n && typeof window.I18n.init === "function") await window.I18n.init();
    if (window.I18n && typeof window.I18n.translatePage === "function") window.I18n.translatePage(document);
    if (window.Theme && typeof window.Theme.init === "function") window.Theme.init();
    loadLocalNotes();
    chrome.storage.local.get(STORE_KEY, (res) => {
      if (res && Array.isArray(res[STORE_KEY]) && res[STORE_KEY].length) {
        channels = MS.normalizeChannels(res[STORE_KEY]);
      }
      renderAll();
    });
  })();
})();
