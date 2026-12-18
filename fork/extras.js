/* Fork addition, after the model of Wholphin for Android TV:
   - resume a few seconds earlier (Settings → Playback → "Rewind on resume"),
   - list view for libraries (button "View: Grid / List" in the library toolbar).
   Loaded after app.js; the app reads WholphinResumeRewind and WholphinListRow through two
   small build patches (fork/build.mjs). Written for Chromium 79 (webOS 6). */
(function () {
  "use strict";
  var REWIND_KEY = "wholphin-fork-resume-rewind",
    VIEW_KEY = "wholphin-fork-library-view",
    REWIND_CHOICES = [0, 5, 10, 15, 30];

  var de = !window.wholphinI18n || window.wholphinI18n.lang !== "en";
  function t(en, german) {
    return de ? german : en;
  }
  function read(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v == null ? fallback : v;
    } catch (_) {
      return fallback;
    }
  }
  function write(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (_) {}
  }
  function el(tag, cls, text, parent) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  }

  // ---- rewind on resume -------------------------------------------------------------
  function rewindSeconds() {
    var v = Number(read(REWIND_KEY, "5"));
    return REWIND_CHOICES.indexOf(v) >= 0 ? v : 5;
  }
  window.WholphinResumeRewind = rewindSeconds;

  function rewindLabel(v) {
    return v ? v + " " + t("seconds", "Sekunden") : t("Off", "Aus");
  }
  function mountRewind() {
    var main = document.getElementById("main");
    if (!main || !main.classList.contains("settings-page") || document.getElementById("fork-rewind-row")) return;
    // The playback section is the one holding the autoplay row (its aria-label is not translated).
    var anchor = main.querySelector('.setting-row[aria-label^="Autoplay next episode"]');
    if (!anchor) return;
    var row = el("button", "setting-row");
    row.id = "fork-rewind-row";
    row.setAttribute("data-no-i18n", "");
    var copy = el("span", "setting-copy", null, row);
    el("span", "setting-title", t("Rewind on resume", "Beim Fortsetzen zurückspringen"), copy);
    el(
      "span",
      "setting-description",
      t("Resume a few seconds earlier to find your way back into the scene.", "Setzt ein paar Sekunden früher fort, damit man leichter wieder hineinfindet."),
      copy,
    );
    var value = el("span", "setting-value", null, row);
    function render() {
      value.textContent = rewindLabel(rewindSeconds());
      row.setAttribute("aria-label", t("Rewind on resume", "Beim Fortsetzen zurückspringen") + ": " + value.textContent);
    }
    row.onclick = function () {
      var i = REWIND_CHOICES.indexOf(rewindSeconds());
      write(REWIND_KEY, String(REWIND_CHOICES[(i + 1) % REWIND_CHOICES.length]));
      render();
    };
    render();
    anchor.parentNode.insertBefore(row, anchor.nextSibling);
  }

  // ---- playback queue on/off ------------------------------------------------------------
  // Off by default: the buttons "Add to queue", "View playback queue", the settings row and the
  // player's "Queue" button go away. Episodes still play on one after another (autoplay).
  var QUEUE_KEY = "wholphin-fork-queue",
    QUEUE_SELECTOR =
      '#main [aria-label="Add to queue"], #main [aria-label="View playback queue"], #main .setting-row[aria-label^="Playback queue"]';
  function queueOn() {
    return read(QUEUE_KEY, "off") === "on";
  }
  function applyQueue() {
    document.body.classList.toggle("fork-no-queue", !queueOn());
    var player = document.getElementById("queue");
    if (player) player.hidden = !queueOn();
    if (queueOn()) return;
    // Buttons of the "More options" menu carry no label, only their (translated) text.
    var texts = ["Add to queue", "View playback queue", "Zur Warteschlange hinzufügen", "Warteschlange anzeigen"];
    var found = Array.prototype.slice.call(document.querySelectorAll(QUEUE_SELECTOR)).concat(
      Array.prototype.filter.call(document.querySelectorAll("#main button:not([aria-label])"), function (b) {
        return texts.indexOf(b.textContent.trim()) >= 0;
      }),
    );
    found.forEach(function (b) {
      if (b.id === "fork-queue-row") return;
      if (document.activeElement === b) {
        var other = b.previousElementSibling || b.nextElementSibling;
        if (other) other.focus();
      }
      b.remove();
    });
    // A "More options" menu left with only "Close" goes away together with its ⋮ button.
    Array.prototype.forEach.call(document.querySelectorAll("#main .detail-more-options"), function (menu) {
      if (menu.querySelectorAll("button").length > 1) return;
      var more = document.querySelector('#main .actions [aria-label="More options"]');
      if (more) {
        if (document.activeElement === more) {
          var other = more.previousElementSibling || more.nextElementSibling;
          if (other) other.focus();
        }
        more.remove();
      }
      menu.remove();
    });
  }
  function mountQueue() {
    var main = document.getElementById("main");
    if (!main || !main.classList.contains("settings-page") || document.getElementById("fork-queue-row")) return;
    var anchor = document.getElementById("fork-rewind-row");
    if (!anchor) return;
    var row = el("button", "setting-row");
    row.id = "fork-queue-row";
    row.setAttribute("data-no-i18n", "");
    var copy = el("span", "setting-copy", null, row);
    el("span", "setting-title", t("Playback queue", "Warteschlange"), copy);
    el(
      "span",
      "setting-description",
      t(
        "Your own list of videos to play one after another. When off, its buttons are hidden. Episodes still play on automatically.",
        "Eigene Liste von Videos, die nacheinander laufen. Aus blendet ihre Knöpfe aus. Folgen laufen trotzdem automatisch weiter.",
      ),
      copy,
    );
    var value = el("span", "setting-value", null, row);
    function render() {
      value.textContent = queueOn() ? t("On", "Ein") : t("Off", "Aus");
      row.setAttribute("aria-label", t("Playback queue", "Warteschlange") + ": " + value.textContent);
    }
    row.onclick = function () {
      write(QUEUE_KEY, queueOn() ? "off" : "on");
      render();
      // The app's own queue row comes back only with a fresh settings page.
      applyQueue();
    };
    render();
    anchor.parentNode.insertBefore(row, anchor.nextSibling);
  }

  // ---- keep the focus on a button while it is busy ----------------------------------------
  // "Mark as watched", the heart and others are switched off while the server answers; the TV
  // then drops the focus and the next arrow key starts again at the first button. The focus goes
  // back to the button as soon as it works again.
  var lastPressed = null;
  document.addEventListener(
    "click",
    function (event) {
      var b = event.target && event.target.closest && event.target.closest("button");
      if (b) lastPressed = b;
    },
    true,
  );
  function focusLost() {
    var a = document.activeElement;
    return !a || a === document.body || a === document.getElementById("main");
  }
  var busyRoot = document.getElementById("main");
  if (busyRoot)
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        var b = r.target;
        if (b !== lastPressed || !b.isConnected) return;
        if (b.disabled) {
          b.forkWasFocused = document.activeElement === b || focusLost();
        } else if (b.forkWasFocused && focusLost()) {
          b.forkWasFocused = false;
          b.focus();
        }
      });
    }).observe(busyRoot, { attributes: true, attributeFilter: ["disabled"], subtree: true });

  // ---- list view for libraries --------------------------------------------------------
  // One title per row as in Plex: poster, title, "2008 · 1h 55min" and two lines of description.
  // Card height in the list (CSS .fork-list-view) plus the grid's row gap.
  window.WholphinListRow = 200 + 24;

  function runtime(ticks) {
    var minutes = Math.round((ticks || 0) / 600000000);
    if (!minutes) return "";
    var h = Math.floor(minutes / 60),
      m = minutes % 60;
    return h ? h + "h " + (m ? m + "min" : "") : m + "min";
  }
  // Adds year, runtime and description to the cards the app draws (it keeps the item on the card).
  function decorate(grid) {
    Array.prototype.forEach.call(grid.querySelectorAll(".card"), function (card) {
      var item = card.forkItem;
      if (!item || card.querySelector(".fork-list-meta")) return;
      var facts = [];
      if (item.ProductionYear) facts.push(item.ProductionYear);
      if (item.Type === "Series" && item.ChildCount)
        facts.push(item.ChildCount + (item.ChildCount === 1 ? t(" season", " Staffel") : t(" seasons", " Staffeln")));
      else if (item.Type !== "Series" && runtime(item.RunTimeTicks)) facts.push(runtime(item.RunTimeTicks));
      el("span", "fork-list-meta", facts.join(" · "), card).setAttribute("data-no-i18n", "");
      if (item.Overview) el("span", "fork-list-overview", item.Overview, card).setAttribute("data-no-i18n", "");
    });
  }

  function listMode() {
    return read(VIEW_KEY, "grid") === "list";
  }
  function applyView() {
    var main = document.getElementById("main"),
      grid = main && main.querySelector("#library-items .library-grid");
    var on = !!grid && !grid.classList.contains("episode-grid") && listMode();
    if (on) decorate(grid);
    if (main && main.classList.contains("fork-list-view") !== on) {
      main.classList.toggle("fork-list-view", on);
      // The library's virtual grid recomputes its rows on resize.
      window.dispatchEvent(new Event("resize"));
    }
  }
  function mountViewToggle() {
    var main = document.getElementById("main"),
      toolbar = main && main.querySelector(".library-toolbar");
    if (!toolbar || toolbar.querySelector(".fork-view-toggle")) return;
    var grid = main.querySelector("#library-items .library-grid");
    if (grid && grid.classList.contains("episode-grid")) return;
    var b = el("button", "fork-view-toggle", null, toolbar);
    b.setAttribute("data-no-i18n", "");
    // A symbol for the current view, as in Plex: four tiles or three lines. The words stay as
    // the button's label for screen readers.
    function render() {
      var list = listMode();
      b.setAttribute("aria-label", t("View: ", "Ansicht: ") + (list ? t("List", "Liste") : t("Grid", "Kacheln")));
      b.innerHTML = list
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/></svg>';
    }
    b.onclick = function () {
      write(VIEW_KEY, listMode() ? "grid" : "list");
      render();
      applyView();
    };
    render();
  }

  var main = document.getElementById("main");
  if (main)
    new MutationObserver(function () {
      mountRewind();
      mountQueue();
      applyQueue();
      mountViewToggle();
      applyView();
    }).observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  applyQueue();
})();
