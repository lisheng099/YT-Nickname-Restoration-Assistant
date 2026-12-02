// Simplified toolbar popup for Viewer edition (detailed settings live in pages/hub/hub.html#settings).
(() => {
  const { LOCAL_NOTES_KEY, RESTORE_NAMES_KEY, FUSE_FE_KEY, FUSE_BE_KEY } = window.AppConfig;

  const countEl = document.getElementById("countText");
  const notesCountEl = document.getElementById("notesCountText");
  const themeSelect = document.getElementById("themeSelect");
  const restoreInput = document.getElementById("restoreNamesInput");
  const localNotesInput = document.getElementById("localNotesInput");
  const fuseContainer = document.getElementById("fuseContainer");
  const fuseBe = document.getElementById("fuseBackendCapsule");
  const fuseFe = document.getElementById("fuseFrontendCapsule");
  const versionSpan = document.getElementById("appVersion");

  if (versionSpan) versionSpan.textContent = "v" + chrome.runtime.getManifest().version;

  // theme, language and profile pickers are the shared ones (js/shared/popup_controls.js), same as the creator popup
  const PC = window.PopupControls;
  PC.initTheme(themeSelect);
  PC.initLanguage(document.getElementById("langSelect"));

  function updateStats() {
    chrome.runtime.sendMessage({ type: "GET_CACHE_COUNT" }, (res) => {
      if (!chrome.runtime.lastError && res && typeof res.count === "number" && countEl) {
        countEl.textContent = res.count.toLocaleString();
      }
    });
    chrome.runtime.sendMessage({ type: "NOTES_COUNT" }, (res) => {
      if (!chrome.runtime.lastError && res && typeof res.count === "number" && notesCountEl) {
        notesCountEl.textContent = res.count.toLocaleString();
      }
    });
  }
  updateStats();

  // Quick toggles (instant save)
  chrome.storage.local.get([RESTORE_NAMES_KEY, LOCAL_NOTES_KEY], (res) => {
    if (restoreInput) restoreInput.checked = res[RESTORE_NAMES_KEY] !== false;
    if (localNotesInput) localNotesInput.checked = res[LOCAL_NOTES_KEY] !== false;
  });
  if (restoreInput) {
    restoreInput.addEventListener("change", () => {
      chrome.storage.local.set({ [RESTORE_NAMES_KEY]: restoreInput.checked });
    });
  }
  if (localNotesInput) {
    localNotesInput.addEventListener("change", () => {
      chrome.storage.local.set({ [LOCAL_NOTES_KEY]: localNotesInput.checked });
    });
  }

  PC.initProfiles({
    select: document.getElementById("profileSelect"),
    renameBtn: document.getElementById("profileRenameBtn"),
    addBtn: document.getElementById("profileAddBtn"),
    editRow: document.getElementById("profileEditRow"),
    editInput: document.getElementById("profileEditInput"),
    editOk: document.getElementById("profileEditOk"),
    editCancel: document.getElementById("profileEditCancel"),
    messages: { get: "NOTES_PROFILES_GET", switch: "NOTES_PROFILE_SWITCH", rename: "NOTES_PROFILE_RENAME", add: "NOTES_PROFILE_ADD" },
    onSwitch: () => updateStats(),
  });

  // Fuse indicator (only shown when tripped)
  function renderFuses(fe, be) {
    const feTrip = fe && fe.status === "TRIPPED";
    const beTrip = be && be.status === "TRIPPED";
    if (!fuseContainer) return;
    fuseContainer.classList.toggle("visible", Boolean(feTrip || beTrip));
    if (fuseBe) {
      fuseBe.className = "fuse-capsule " + (beTrip ? "tripped" : "normal");
      fuseBe.title = beTrip ? (be.reason || "Backend paused") : "OK";
    }
    if (fuseFe) {
      fuseFe.className = "fuse-capsule " + (feTrip ? "tripped" : "normal");
      fuseFe.title = feTrip ? (fe.reason || "Frontend paused") : "OK";
    }
  }
  chrome.storage.local.get([FUSE_FE_KEY, FUSE_BE_KEY], (res) => renderFuses(res[FUSE_FE_KEY], res[FUSE_BE_KEY]));
  if (fuseBe) {
    fuseBe.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "RESET_FUSE", target: "backend" }, () => {
        chrome.storage.local.get([FUSE_FE_KEY, FUSE_BE_KEY], (res) => renderFuses(res[FUSE_FE_KEY], res[FUSE_BE_KEY]));
      });
    });
  }
  if (fuseFe) {
    fuseFe.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "RESET_FUSE", target: "frontend" }, () => {
        chrome.storage.local.get([FUSE_FE_KEY, FUSE_BE_KEY], (res) => renderFuses(res[FUSE_FE_KEY], res[FUSE_BE_KEY]));
      });
    });
  }

  // Hub navigation buttons
  const openHub = (hash) => {
    chrome.tabs.create({ url: chrome.runtime.getURL(`pages/hub/hub.html#${hash}`) });
    window.close();
  };
  document.getElementById("openManagerBtn")?.addEventListener("click", () => openHub("manager"));
  document.getElementById("openMultiChatBtn")?.addEventListener("click", () => {
    chrome.windows.create({
      url: chrome.runtime.getURL("pages/multichat/multichat.html"),
      type: "popup",
      width: 520,
      height: 760,
    });
    window.close();
  });
  document.getElementById("openSettingsBtn")?.addEventListener("click", () => openHub("settings"));
  document.getElementById("openManualBtn")?.addEventListener("click", () => openHub("manual"));
  document.getElementById("openReadmeBtn")?.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("pages/readme/readme.html") });
  });
  document.getElementById("openTwitterBtn")?.addEventListener("click", () => {
    chrome.tabs.create({ url: "https://x.com/Boo12087" });
  });
})();
