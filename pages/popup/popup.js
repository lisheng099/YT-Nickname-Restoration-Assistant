// Simplified toolbar popup for Viewer edition (detailed settings live in pages/hub/hub.html#settings).
(() => {
  const { LOCAL_NOTES_KEY, RESTORE_NAMES_KEY, POPOUT_STYLE_KEY, FUSE_FE_KEY, FUSE_BE_KEY } = window.AppConfig;

  const countEl = document.getElementById("countText");
  const notesCountEl = document.getElementById("notesCountText");
  const themeSelect = document.getElementById("themeSelect");
  const restoreInput = document.getElementById("restoreNamesInput");
  const localNotesInput = document.getElementById("localNotesInput");
  const urlInput = document.getElementById("popoutTargetUrlInput");
  const greenInput = document.getElementById("popoutGreenScreenInput");
  const horizInput = document.getElementById("popoutHorizontalInput");
  const transInput = document.getElementById("popoutTransparentBubblesInput");
  const noPopupInput = document.getElementById("popoutDisableNotePopupInput");
  const fuseContainer = document.getElementById("fuseContainer");
  const fuseBe = document.getElementById("fuseBackendCapsule");
  const fuseFe = document.getElementById("fuseFrontendCapsule");
  const versionSpan = document.getElementById("appVersion");

  if (versionSpan) versionSpan.textContent = "v" + chrome.runtime.getManifest().version;

  if (window.I18n) {
    window.I18n.init().then(() => window.I18n.translatePage(document));
  }

  if (themeSelect && window.ThemeManager) {
    window.ThemeManager.init().then((mode) => { themeSelect.value = mode; });
    themeSelect.addEventListener("change", (e) => window.ThemeManager.setMode(e.target.value));
  }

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

  // OBS Popout Basic Capture (instant save)
  if (urlInput && greenInput && horizInput && POPOUT_STYLE_KEY) {
    const renderPopout = (raw) => {
      const cfg = raw && typeof raw === "object" ? raw : {};
      urlInput.value = typeof cfg.targetUrl === "string" ? cfg.targetUrl : "";
      greenInput.checked = Boolean(cfg.greenScreen);
      horizInput.checked = Boolean(cfg.horizontal);
      if (transInput) transInput.checked = Boolean(cfg.transparentBubbles);
    if (noPopupInput) noPopupInput.checked = Boolean(cfg.disableNotePopup);
    };
    chrome.storage.local.get([POPOUT_STYLE_KEY], (res) => renderPopout(res ? res[POPOUT_STYLE_KEY] : null));
    let timer = null;
    const savePopout = () => {
      chrome.storage.local.set({
        [POPOUT_STYLE_KEY]: {
          targetUrl: urlInput.value.trim(),
          greenScreen: greenInput.checked,
          horizontal: horizInput.checked,
          transparentBubbles: Boolean(transInput && transInput.checked),
        disableNotePopup: Boolean(noPopupInput && noPopupInput.checked),
        },
      });
    };
    urlInput.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(savePopout, 250);
    });
    urlInput.addEventListener("change", savePopout);
    greenInput.addEventListener("change", savePopout);
    horizInput.addEventListener("change", savePopout);
    if (transInput) transInput.addEventListener("change", savePopout);
  if (noPopupInput) noPopupInput.addEventListener("change", savePopout);
  }

  // Profile switcher with inline editor (no window.prompt to avoid popup closing / warnings)
  const profileSelect = document.getElementById("profileSelect");
  const profileRenameBtn = document.getElementById("profileRenameBtn");
  const profileAddBtn = document.getElementById("profileAddBtn");
  const editRow = document.getElementById("profileEditRow");
  const editInput = document.getElementById("profileEditInput");
  const editOk = document.getElementById("profileEditOk");
  const editCancel = document.getElementById("profileEditCancel");
  let editMode = null; // "rename" | "add"

  function renderProfiles(res) {
    if (!profileSelect || !res || !Array.isArray(res.list)) return;
    profileSelect.textContent = "";
    for (const p of res.list) {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      if (p.id === res.active) opt.selected = true;
      profileSelect.appendChild(opt);
    }
  }
  function loadProfiles() {
    if (!profileSelect) return;
    chrome.runtime.sendMessage({ type: "NOTES_PROFILES_GET" }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) return;
      renderProfiles(res);
    });
  }
  function openEdit(mode, initial, placeholder) {
    if (!editRow || !editInput) return;
    editMode = mode;
    editInput.value = initial || "";
    editInput.placeholder = placeholder || "";
    editRow.style.display = "flex";
    editInput.focus();
    editInput.select();
  }
  function closeEdit() {
    editMode = null;
    if (editRow) editRow.style.display = "none";
  }
  function commitEdit() {
    const val = (editInput ? editInput.value : "").trim();
    const mode = editMode;
    closeEdit();
    if (!val || !mode) return;
    if (mode === "rename" && profileSelect) {
      chrome.runtime.sendMessage(
        { type: "NOTES_PROFILE_RENAME", profileId: profileSelect.value, name: val },
        (res) => {
          if (!chrome.runtime.lastError && res && res.ok) renderProfiles(res);
        },
      );
    } else if (mode === "add") {
      chrome.runtime.sendMessage({ type: "NOTES_PROFILE_ADD", name: val }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) return;
        const added = res.list[res.list.length - 1];
        if (added) {
          chrome.runtime.sendMessage({ type: "NOTES_PROFILE_SWITCH", profileId: added.id }, (sw) => {
            renderProfiles(sw && sw.ok ? sw : res);
            updateStats();
          });
        } else {
          renderProfiles(res);
        }
      });
    }
  }

  if (profileSelect) {
    loadProfiles();
    profileSelect.addEventListener("change", () => {
      chrome.runtime.sendMessage({ type: "NOTES_PROFILE_SWITCH", profileId: profileSelect.value }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) return;
        renderProfiles(res);
        updateStats();
      });
    });
  }
  if (editOk) editOk.addEventListener("click", commitEdit);
  if (editCancel) editCancel.addEventListener("click", closeEdit);
  if (editInput) {
    editInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); commitEdit(); }
      else if (e.key === "Escape") { e.preventDefault(); closeEdit(); }
    });
  }
  if (profileRenameBtn) {
    profileRenameBtn.addEventListener("click", () => {
      const opt = profileSelect && profileSelect.options[profileSelect.selectedIndex];
      const hint = window.I18n ? window.I18n.t("profile_rename_prompt") : "New name";
      openEdit("rename", opt ? opt.textContent : "", hint);
    });
  }
  if (profileAddBtn) {
    profileAddBtn.addEventListener("click", () => {
      const hint = window.I18n ? window.I18n.t("profile_add_prompt") : "New profile name";
      openEdit("add", "", hint);
    });
  }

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
  document.getElementById("openSettingsBtn")?.addEventListener("click", () => openHub("settings"));
  document.getElementById("openManualBtn")?.addEventListener("click", () => openHub("manual"));
  document.getElementById("openReadmeBtn")?.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("README.txt") });
  });
  document.getElementById("openTwitterBtn")?.addEventListener("click", () => {
    chrome.tabs.create({ url: "https://x.com/Boo12087" });
  });
})();
