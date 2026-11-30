document.addEventListener("DOMContentLoaded", async () => {
  if (window.ThemeManager) await window.ThemeManager.init();
  await I18n.init();
  I18n.render();

  const versionEl = document.getElementById("manualVersion");
  if (versionEl) versionEl.textContent = "v" + chrome.runtime.getManifest().version;
  document.title = I18n.t("manual") + " - " + I18n.t("app_title");

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && window.AppConfig && changes[window.AppConfig.LANG_KEY]) {
      I18n.init().then(() => {
        I18n.render();
        document.title = I18n.t("manual") + " - " + I18n.t("app_title");
      });
    }
  });
});