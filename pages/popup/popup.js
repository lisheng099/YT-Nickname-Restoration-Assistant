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

  // Counts
  chrome.runtime.sendMessage({ type: "GET_CACHE_COUNT" }, (res) => {
    if (!chrome.runtime.lastError && res && typeof res.count === "number" && countEl) {
      countEl.textContent = res.count.toLocaleString();
    }
  });
  chrome.runtime.sendMessage({ type: "NOTES_GET_ALL" }, (res) => {
    if (!chrome.runtime.lastError && res && res.records && notesCountEl) {
      notesCountEl.textContent = Object.keys(res.records).length.toLocaleString();
    }
  });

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
    chrome.storage.local.get([POPOUT_STYLE_KEY], (res) => {
      const cfg = res && res[POPOUT_STYLE_KEY] && typeof res[POPOUT_STYLE_KEY] === "object" ? res[POPOUT_STYLE_KEY] : {};
      urlInput.value = typeof cfg.targetUrl === "string" ? cfg.targetUrl : "";
      greenInput.checked = Boolean(cfg.greenScreen);
      horizInput.checked = Boolean(cfg.horizontal);
    });
    let timer = null;
    const savePopout = () => {
      chrome.storage.local.set({
        [POPOUT_STYLE_KEY]: {
          targetUrl: urlInput.value.trim(),
          greenScreen: greenInput.checked,
          horizontal: horizInput.checked,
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
  }

  // Profile switcher
  const profileSelect = document.getElementById("profileSelect");
  const profileRenameBtn = document.getElementById("profileRenameBtn");
  const profileAddBtn = document.getElementById("profileAddBtn");
  function refreshProfiles() {
    if (!profileSelect) return;
    chrome.runtime.sendMessage({ type: "NOTES_GET_PROFILES" }, (res) => {
      if (chrome.runtime.lastError || !res || !Array.isArray(res.profiles)) return;
      profileSelect.innerHTML = "";
      for (const p of res.profiles) {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = p.name;
        if (p.id === res.activeId) opt.selected = true;
        profileSelect.appendChild(opt);
      }
    });
  }
  if (profileSelect) {
    refreshProfiles();
    profileSelect.addEventListener("change", () => {
      chrome.runtime.sendMessage({ type: "NOTES_SET_ACTIVE_PROFILE", id: profileSelect.value }, () => {
        chrome.runtime.sendMessage({ type: "NOTES_GET_ALL" }, (res) => {
          if (!chrome.runtime.lastError && res && res.records && notesCountEl) {
            notesCountEl.textContent = Object.keys(res.records).length.toLocaleString();
          }
        });
      });
    });
    if (profileRenameBtn) {
      profileRenameBtn.addEventListener("click", () => {
        const opt = profileSelect.options[profileSelect.selectedIndex];
        const next = prompt(window.I18n ? window.I18n.t("profile_rename_prompt") : "New name:", opt ? opt.textContent : "");
        if (next && next.trim()) {
          chrome.runtime.sendMessage({ type: "NOTES_RENAME_PROFILE", id: profileSelect.value, name: next.trim() }, refreshProfiles);
        }
      });
    }
    if (profileAddBtn) {
      profileAddBtn.addEventListener("click", () => {
        const next = prompt(window.I18n ? window.I18n.t("profile_add_prompt") : "New profile name:", "");
        if (next && next.trim()) {
          chrome.runtime.sendMessage({ type: "NOTES_ADD_PROFILE", name: next.trim() }, refreshProfiles);
        }
      });
    }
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
