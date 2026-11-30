/* Controls both extensions' toolbar popups (and pages) share: the theme picker, the language picker and the
 * nickname-profile switcher. One implementation, so the two popups look and behave the same.
 *
 *   PopupControls.initTheme(select)
 *   PopupControls.initLanguage(select, { onChange(lang) })      needs i18n.js + locales.js loaded first
 *   PopupControls.initProfiles({ select, renameBtn, addBtn, editRow, editInput, editOk, editCancel,
 *                                messages: { get, switch, rename, add }, onSwitch(data) })
 *
 * Profile answers may be { ok, data: { active, list } } (creator) or { ok, active, list } (viewer). */
const PopupControls = {
  initTheme(select) {
    if (!select || !window.ThemeManager) return;
    window.ThemeManager.init().then((mode) => {
      select.value = mode;
    });
    window.ThemeManager.onChange((_resolved, mode) => {
      if (select.value !== mode) select.value = mode;
    });
    select.addEventListener("change", (e) => window.ThemeManager.setMode(e.target.value));
  },

  /** Translates the page now and again whenever the language changes (here or in another page). */
  initLanguage(select, { onChange } = {}) {
    const I18n = window.I18n;
    if (!I18n) return Promise.resolve("en");
    const key = (window.AppConfig && window.AppConfig.LANG_KEY) || "yt_realname_lang";
    const apply = (lang) => {
      I18n.setLang(lang);
      I18n.translatePage(document);
      if (select) select.value = I18n.getLang();
      if (typeof onChange === "function") onChange(I18n.getLang());
    };
    if (select) {
      select.addEventListener("change", () => {
        const lang = select.value;
        chrome.storage.local.set({ [key]: lang }, () => apply(lang));
      });
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[key] && changes[key].newValue && changes[key].newValue !== I18n.getLang()) {
        apply(changes[key].newValue);
      }
    });
    return I18n.init().then((lang) => {
      apply(lang);
      return lang;
    });
  },

  initProfiles({ select, renameBtn, addBtn, editRow, editInput, editOk, editCancel, messages, onSwitch } = {}) {
    if (!select || !messages) return;
    const t = (k, fallback) => {
      const s = window.I18n ? window.I18n.t(k) : k;
      return s && s !== k ? s : fallback;
    };
    const send = (msg) =>
      new Promise((resolve) => {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError || !res || !res.ok) return resolve(null);
          resolve(res.data && Array.isArray(res.data.list) ? res.data : res);
        });
      });
    const render = (data) => {
      if (!data || !Array.isArray(data.list)) return;
      select.textContent = "";
      for (const p of data.list) {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = p.name;
        if (p.id === data.active) opt.selected = true;
        select.appendChild(opt);
      }
    };
    const switchTo = async (profileId) => {
      const data = await send({ type: messages.switch, profileId });
      render(data);
      if (data && typeof onSwitch === "function") onSwitch(data);
    };

    send({ type: messages.get }).then(render);
    select.addEventListener("change", () => switchTo(select.value));

    let mode = null; // "rename" | "add"
    const open = (m, initial, placeholder) => {
      if (!editRow || !editInput) return;
      mode = m;
      editInput.value = initial || "";
      editInput.placeholder = placeholder || "";
      editRow.hidden = false;
      editRow.style.display = "flex";
      editInput.focus();
      editInput.select();
    };
    const close = () => {
      mode = null;
      if (editRow) {
        editRow.hidden = true;
        editRow.style.display = "none";
      }
    };
    const commit = async () => {
      const val = (editInput ? editInput.value : "").trim();
      const m = mode;
      close();
      if (!val || !m) return;
      if (m === "rename") {
        render(await send({ type: messages.rename, profileId: select.value, name: val }));
        return;
      }
      const added = await send({ type: messages.add, name: val });
      if (!added) return;
      render(added);
      const last = added.list[added.list.length - 1];
      if (last) await switchTo(last.id);
    };
    if (editOk) editOk.addEventListener("click", commit);
    if (editCancel) editCancel.addEventListener("click", close);
    if (editInput) {
      editInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      });
    }
    if (renameBtn) {
      renameBtn.addEventListener("click", () => {
        const cur = select.options[select.selectedIndex];
        open("rename", cur ? cur.textContent : "", t("profile_rename_prompt", "New profile name"));
      });
    }
    if (addBtn) addBtn.addEventListener("click", () => open("add", "", t("profile_add_prompt", "New profile name")));
  },
};

if (typeof window !== "undefined") window.PopupControls = PopupControls;
