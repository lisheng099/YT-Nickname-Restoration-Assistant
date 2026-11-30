// Full-page Settings logic for Viewer edition (embedded in pages/hub/hub.html#settings).
(() => {
  const {
    SETTINGS_KEY,
    CLICK_TO_COPY_KEY,
    LOCAL_NOTES_KEY,
    RESTORE_NAMES_KEY,
    FETCH_SPEED_KEY,
    POPOUT_STYLE_KEY,
    DEFAULT_MAX_LENGTH,
    DEFAULT_TTL_DAYS,
    DEFAULT_DELETE_DAYS,
    DEFAULT_DEBUG_MODE,
    LANG_KEY,
    FUSE_FE_KEY,
    FUSE_BE_KEY,
  } = window.AppConfig;

  const langSelect = document.getElementById("langSelect");
  const restoreInput = document.getElementById("restoreNamesInput");
  const localNotesInput = document.getElementById("localNotesInput");
  const maxLengthInput = document.getElementById("maxLengthInput");
  const ttlDaysInput = document.getElementById("ttlDaysInput");
  const deleteDaysInput = document.getElementById("deleteDaysInput");
  const dualNodeInput = document.getElementById("dualNodeInput");
  const clickToCopyInput = document.getElementById("clickToCopyInput");
  const fetchSpeedSelect = document.getElementById("fetchSpeedSelect");
  const debugModeInput = document.getElementById("debugModeInput");
  const saveSettingsBtn = document.getElementById("saveSettingsBtn");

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
  if (window.ThemeManager) window.ThemeManager.init();

  if (window.I18n) {
    window.I18n.init().then(() => {
      window.I18n.translatePage(document);
      if (langSelect) langSelect.value = window.I18n.getLang();
    });
  }
  if (langSelect) {
    langSelect.addEventListener("change", () => {
      const lang = langSelect.value;
      chrome.storage.local.set({ [LANG_KEY]: lang }, () => {
        if (window.I18n) window.I18n.setLang(lang);
        if (window.I18n) window.I18n.translatePage(document);
      });
    });
  }

  // Load & save general settings
  chrome.storage.local.get(
    [SETTINGS_KEY, CLICK_TO_COPY_KEY, LOCAL_NOTES_KEY, RESTORE_NAMES_KEY, FETCH_SPEED_KEY, FUSE_FE_KEY, FUSE_BE_KEY],
    (res) => {
      const s = res[SETTINGS_KEY] || {};
      if (maxLengthInput) maxLengthInput.value = s.maxLength || DEFAULT_MAX_LENGTH;
      if (ttlDaysInput) ttlDaysInput.value = s.ttlDays || DEFAULT_TTL_DAYS;
      if (deleteDaysInput) deleteDaysInput.value = s.deleteDays || DEFAULT_DELETE_DAYS;
      if (dualNodeInput) dualNodeInput.checked = s.dualNode !== false;
      if (debugModeInput) debugModeInput.checked = s.debugMode ?? DEFAULT_DEBUG_MODE;
      if (clickToCopyInput) clickToCopyInput.checked = Boolean(res[CLICK_TO_COPY_KEY]);
      if (localNotesInput) localNotesInput.checked = res[LOCAL_NOTES_KEY] !== false;
      if (restoreInput) restoreInput.checked = res[RESTORE_NAMES_KEY] !== false;
      if (fetchSpeedSelect) fetchSpeedSelect.value = res[FETCH_SPEED_KEY] || "NORMAL";
      renderFuses(res[FUSE_FE_KEY], res[FUSE_BE_KEY], Boolean(s.debugMode));
    },
  );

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

  if (saveSettingsBtn) {
    saveSettingsBtn.addEventListener("click", () => {
      const maxLength = Math.min(50, Math.max(5, parseInt(maxLengthInput.value, 10) || DEFAULT_MAX_LENGTH));
      const ttlDays = Math.min(365, Math.max(1, parseInt(ttlDaysInput.value, 10) || DEFAULT_TTL_DAYS));
      const deleteDays = Math.min(730, Math.max(7, parseInt(deleteDaysInput.value, 10) || DEFAULT_DELETE_DAYS));
      chrome.storage.local.set(
        {
          [SETTINGS_KEY]: {
            maxLength,
            ttlDays,
            deleteDays,
            dualNode: Boolean(dualNodeInput && dualNodeInput.checked),
            debugMode: Boolean(debugModeInput && debugModeInput.checked),
          },
          [CLICK_TO_COPY_KEY]: Boolean(clickToCopyInput && clickToCopyInput.checked),
          [LOCAL_NOTES_KEY]: Boolean(localNotesInput && localNotesInput.checked),
          [RESTORE_NAMES_KEY]: Boolean(restoreInput && restoreInput.checked),
          [FETCH_SPEED_KEY]: fetchSpeedSelect ? fetchSpeedSelect.value : "NORMAL",
        },
        () => {
          const orig = saveSettingsBtn.textContent;
          saveSettingsBtn.textContent = window.I18n ? window.I18n.t("saved") : "Saved!";
          saveSettingsBtn.classList.add("saved");
          setTimeout(() => {
            saveSettingsBtn.textContent = orig;
            saveSettingsBtn.classList.remove("saved");
          }, 1500);
        },
      );
    });
  }

  // OBS Popout Basic Capture (instant save + live sync with toolbar popup)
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
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[POPOUT_STYLE_KEY] && document.activeElement !== urlInput) {
        renderPopout(changes[POPOUT_STYLE_KEY].newValue);
      }
    });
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

  // Profile switcher with inline editor (no window.prompt)
  const profileSelect = document.getElementById("profileSelect");
  const profileRenameBtn = document.getElementById("profileRenameBtn");
  const profileAddBtn = document.getElementById("profileAddBtn");
  const editRow = document.getElementById("profileEditRow");
  const editInput = document.getElementById("profileEditInput");
  const editOk = document.getElementById("profileEditOk");
  const editCancel = document.getElementById("profileEditCancel");
  let editMode = null;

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
      if (!chrome.runtime.lastError && res && res.ok) renderProfiles(res);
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
        (res) => { if (!chrome.runtime.lastError && res && res.ok) renderProfiles(res); },
      );
    } else if (mode === "add") {
      chrome.runtime.sendMessage({ type: "NOTES_PROFILE_ADD", name: val }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) return;
        const added = res.list[res.list.length - 1];
        if (added) {
          chrome.runtime.sendMessage({ type: "NOTES_PROFILE_SWITCH", profileId: added.id }, (sw) => {
            renderProfiles(sw && sw.ok ? sw : res);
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
        if (!chrome.runtime.lastError && res && res.ok) renderProfiles(res);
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
      openEdit("rename", opt ? opt.textContent : "", window.I18n ? window.I18n.t("profile_rename_prompt") : "New name");
    });
  }
  if (profileAddBtn) {
    profileAddBtn.addEventListener("click", () => {
      openEdit("add", "", window.I18n ? window.I18n.t("profile_add_prompt") : "New profile name");
    });
  }

  // Fuse status
  function renderFuses(fe, be, debug) {
    const feTrip = fe && fe.status === "TRIPPED";
    const beTrip = be && be.status === "TRIPPED";
    if (!fuseContainer) return;
    fuseContainer.classList.toggle("visible", Boolean(feTrip || beTrip || debug));
    if (fuseBe) {
      fuseBe.className = "fuse-capsule " + (beTrip ? "tripped" : "normal");
      fuseBe.title = beTrip ? (be.reason || "Backend paused") : "OK";
    }
    if (fuseFe) {
      fuseFe.className = "fuse-capsule " + (feTrip ? "tripped" : "normal");
      fuseFe.title = feTrip ? (fe.reason || "Frontend paused") : "OK";
    }
  }
  if (fuseBe) {
    fuseBe.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "RESET_FUSE", target: "backend" }, () => {
        chrome.storage.local.get([FUSE_FE_KEY, FUSE_BE_KEY], (res) => renderFuses(res[FUSE_FE_KEY], res[FUSE_BE_KEY], Boolean(debugModeInput && debugModeInput.checked)));
      });
    });
  }
  if (fuseFe) {
    fuseFe.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "RESET_FUSE", target: "frontend" }, () => {
        chrome.storage.local.get([FUSE_FE_KEY, FUSE_BE_KEY], (res) => renderFuses(res[FUSE_FE_KEY], res[FUSE_BE_KEY], Boolean(debugModeInput && debugModeInput.checked)));
      });
    });
  }

  document.getElementById("openReadmeBtn")?.addEventListener("click", () => {
    chrome.tabs.create({ url: chrome.runtime.getURL("README.txt") });
  });
  document.getElementById("openTwitterBtn")?.addEventListener("click", () => {
    chrome.tabs.create({ url: "https://x.com/Boo12087" });
  });
})();
