// Viewer edition Hub: left sidebar switching between Viewers (manager), Settings, and Manual.
(() => {
  const VIEWS = [
    { id: "manager", i18n: "tab_manager", fallback: "📋 觀眾資料", src: "../manager/manager.html" },
    { id: "settings", i18n: "tab_settings", fallback: "⚙️ 偏好設定", src: "../settings/settings.html" },
    { id: "manual", i18n: "tab_manual", fallback: "📖 使用說明", src: "../manual/manual.html" },
  ];

  const nav = document.getElementById("nav");
  const main = document.getElementById("main");
  const themeSelect = document.getElementById("themeSelect");
  const frames = new Map();

  if (themeSelect && window.ThemeManager) {
    window.ThemeManager.init().then((mode) => { themeSelect.value = mode; });
    window.ThemeManager.onChange((_r, mode) => { if (themeSelect.value !== mode) themeSelect.value = mode; });
    themeSelect.addEventListener("change", (e) => window.ThemeManager.setMode(e.target.value));
  }

  for (const v of VIEWS) {
    const a = document.createElement("a");
    a.href = `#${v.id}`;
    a.dataset.view = v.id;
    a.setAttribute("data-i18n", v.i18n);
    a.textContent = v.fallback;
    nav.appendChild(a);
  }

  if (window.I18n) {
    window.I18n.init().then(() => window.I18n.translatePage(document));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && window.AppConfig && changes[window.AppConfig.LANG_KEY]) {
        window.I18n.init().then(() => window.I18n.translatePage(document));
        // the other pages were drawn in the old language: draw them again
        for (const f of frames.values()) if (f.hidden) f.contentWindow?.location.reload();
      }
    });
  }

  function show(id) {
    const view = VIEWS.find((v) => v.id === id) || VIEWS[0];
    if (!frames.has(view.id)) {
      const f = document.createElement("iframe");
      f.src = view.src;
      f.title = view.fallback;
      main.appendChild(f);
      frames.set(view.id, f);
    }
    for (const [k, f] of frames) f.hidden = k !== view.id;
    for (const a of nav.querySelectorAll("a[data-view]")) {
      if (a.dataset.view === view.id) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
  }

  const fromHash = () => location.hash.replace(/^#/, "") || "manager";
  window.addEventListener("hashchange", () => show(fromHash()));
  show(fromHash());
})();
