// The one pager both extensions use for long lists (creator: viewer data, saved streams, report tables;
// viewer: viewer data). Prev / "2 / 7" / Next and a small page-size dropdown, hidden while the whole
// list fits on one page. Buttons take the page's own button classes so it matches each page's style.
//
//   const pager = SmPager.create(document.getElementById("pager"), { size: 50, onChange: render });
//   const rows = pager.slice(list);   // rows of the current page (also redraws the pager)
//   pager.reset();                    // back to page 1 after a new search / filter
(function (root) {
  const SIZES = [20, 50, 100];

  /** Which rows a page shows; a page past the end snaps to the last page (the list can shrink). */
  function pageWindow(total, page, size) {
    const s = Math.max(1, Math.floor(size) || 1);
    const t = Math.max(0, Math.floor(total) || 0);
    const pages = Math.max(1, Math.ceil(t / s));
    const p = Math.min(Math.max(0, Math.floor(page) || 0), pages - 1);
    return { page: p, pages, start: p * s, end: Math.min(t, (p + 1) * s) };
  }

  function label(key, fallback, params) {
    try {
      const I = root.I18n;
      if (I && typeof I.t === "function") {
        const v = I.t(key, params);
        if (v && v !== key) return v;
      }
    } catch {
      /* no translations on this page */
    }
    return params ? fallback.replace(/\{(\w+)\}/g, (_m, k) => String(params[k])) : fallback;
  }

  function readSize(storageKey, sizes, fallback) {
    try {
      const v = Number(root.localStorage && storageKey ? root.localStorage.getItem(storageKey) : NaN);
      if (sizes.includes(v)) return v;
    } catch {
      /* storage blocked */
    }
    return fallback;
  }

  function create(mount, opts = {}) {
    const sizes = opts.sizes || SIZES;
    const state = {
      page: 0,
      size: readSize(opts.storageKey, sizes, opts.size || sizes[0]),
      start: 0,
    };
    const onChange = opts.onChange || (() => {});
    const btnClass = opts.buttonClass || "";
    const doc = mount.ownerDocument;

    mount.classList.add("sm-pager");
    mount.setAttribute("role", "navigation");
    mount.setAttribute("aria-label", label("page_nav", "分頁"));
    mount.style.cssText +=
      ";display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:center;margin-top:10px;";

    const prev = doc.createElement("button");
    prev.type = "button";
    prev.className = btnClass;
    const info = doc.createElement("span");
    info.className = opts.infoClass || "muted";
    info.setAttribute("aria-live", "polite");
    const next = doc.createElement("button");
    next.type = "button";
    next.className = btnClass;
    const select = doc.createElement("select");
    select.className = opts.selectClass || "";
    select.style.width = "auto";
    mount.replaceChildren(prev, info, next, select);

    function drawLabels() {
      prev.textContent = label("prev_page", "上一頁");
      next.textContent = label("next_page", "下一頁");
      select.setAttribute("aria-label", label("page_size_label", "每頁筆數"));
      select.replaceChildren(
        ...sizes.map((n) => {
          const o = doc.createElement("option");
          o.value = String(n);
          o.textContent = label("page_size", "每頁 {n} 筆", { n });
          return o;
        }),
      );
      select.value = String(state.size);
    }
    drawLabels();

    prev.addEventListener("click", () => {
      state.page--;
      onChange();
    });
    next.addEventListener("click", () => {
      state.page++;
      onChange();
    });
    select.addEventListener("change", () => {
      state.size = Number(select.value) || state.size;
      state.page = 0;
      try {
        if (opts.storageKey) root.localStorage.setItem(opts.storageKey, String(state.size));
      } catch {
        /* storage blocked */
      }
      onChange();
    });

    const api = {
      /** Rows of the current page; also updates the pager. */
      slice(list) {
        const w = pageWindow(list.length, state.page, state.size);
        state.page = w.page;
        state.start = w.start;
        mount.hidden = list.length <= state.size; // everything fits on this page
        if (mount.hidden) mount.style.display = "none";
        else mount.style.display = "flex";
        info.textContent = `${w.page + 1} / ${w.pages}`;
        prev.disabled = w.page === 0;
        next.disabled = w.page >= w.pages - 1;
        return list.slice(w.start, w.end);
      },
      reset() {
        state.page = 0;
      },
      /** Hide the pager without touching the page (a view with no paged list right now). */
      hide() {
        mount.hidden = true;
        mount.style.display = "none";
      },
      /** Redraw button texts after the language changed. */
      relabel: drawLabels,
      get page() {
        return state.page;
      },
      set page(p) {
        state.page = p;
      },
      get size() {
        return state.size;
      },
      get start() {
        return state.start;
      },
    };
    return api;
  }

  const SmPager = { create, pageWindow, SIZES };
  if (typeof module !== "undefined" && module.exports) module.exports = SmPager;
  else root.SmPager = SmPager;
})(typeof self !== "undefined" ? self : globalThis);
