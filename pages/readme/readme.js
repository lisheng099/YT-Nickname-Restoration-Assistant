// README.txt opened directly is shown without a charset, so Chinese text turns into mojibake: read it as UTF-8 here.
fetch(chrome.runtime.getURL("README.txt"))
  .then((res) => res.text())
  .then((text) => {
    document.getElementById("text").textContent = text;
  })
  .catch((e) => {
    document.getElementById("text").textContent = String(e);
  });
