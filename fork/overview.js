/* Fork addition: "More" for shortened descriptions, as in Plex. Detail pages (movies, series,
   the season view with its episodes, collections, people) cut the description after a few
   lines. When it is cut, a "More" button joins the page's button row (or a row of its own)
   and shows the whole text; "Less" shortens it again. On a person page the button stands
   in the text itself.
   Written for Chromium 79 (webOS 6). */
(function () {
  "use strict";
  var de = !window.wholphinI18n || window.wholphinI18n.lang !== "en";
  function t(en, german) {
    return de ? german : en;
  }
  var main = document.getElementById("main");
  if (!main) return;

  function overview() {
    return main.classList.contains("detail-page") ? main.querySelector(".overview") : null;
  }
  /* The biography of a person: up to six lines, "More" directly behind the "…" in the last one
     (no row of its own). The text is shortened word by word until the button fits as well. */
  var LINES = 6;
  function biography(text) {
    var bio = text.forkBio;
    if (!bio) {
      bio = text.forkBio = { full: text.textContent.trim(), brief: text.textContent.trim().replace(/\s*\n\s*/g, "\n"), node: document.createTextNode(""), width: 0, open: false };
      bio.more = document.createElement("button");
      bio.more.id = "fork-more";
      bio.more.className = "fork-bio-more";
      bio.more.setAttribute("data-no-i18n", "");
      bio.more.onclick = function () {
        bio.open = !bio.open;
        bio.width = 0;
        biography(text);
        if (!bio.open) main.scrollTop = 0;
      };
      text.textContent = "";
      text.appendChild(bio.node);
      text.classList.add("fork-bio");
    }
    if (bio.width === text.clientWidth) return;
    bio.width = text.clientWidth;
    var limit = parseFloat(getComputedStyle(text).lineHeight) * (LINES + 0.5);
    bio.node.nodeValue = bio.brief; // without the blank lines between paragraphs
    if (!bio.more.parentNode) {
      if (text.clientHeight <= limit) return; // short enough, no button
      text.appendChild(bio.more);
      var active = document.activeElement;
      // The page starts on "More" instead of the first movie below it; not when the text came
      // later (fork/biography.js), the focus must not jump away under the user's finger.
      if (!text.classList.contains("fork-bio-late") && active && active.closest(".season-grid") && active === active.parentNode.firstElementChild) bio.more.focus();
    }
    bio.more.textContent = bio.open ? t("Less", "Weniger") : t("More", "Mehr");
    text.classList.toggle("fork-bio-open", bio.open);
    if (bio.open) {
      bio.node.nodeValue = bio.full + " ";
      return;
    }
    var low = 0,
      high = bio.brief.length;
    while (low < high) {
      var middle = Math.ceil((low + high) / 2);
      bio.node.nodeValue = shortened(bio.brief, middle);
      if (text.clientHeight <= limit) low = middle;
      else high = middle - 1;
    }
    bio.node.nodeValue = shortened(bio.brief, low);
  }
  function shortened(full, length) {
    return full.slice(0, length).replace(/\s+\S*$/, "").replace(/[\s.,;:–-]+$/, "") + " … ";
  }
  function update() {
    var text = overview(),
      more = document.getElementById("fork-more");
    if (!text) {
      if (more) more.remove();
      return;
    }
    if (main.classList.contains("fork-person-page")) return biography(text);
    var open = text.classList.contains("fork-overview-open"),
      cut = open || text.scrollHeight > text.clientHeight + 2;
    if (!cut) {
      if (more && document.activeElement !== more) {
        var row = more.parentNode;
        more.remove();
        if (row.classList.contains("fork-more-actions") && !row.children.length) row.remove();
      }
      return;
    }
    if (!more) {
      more = document.createElement("button");
      more.id = "fork-more";
      more.className = "fork-more";
      more.setAttribute("data-no-i18n", "");
      more.onclick = function () {
        var shown = overview();
        if (!shown) return;
        shown.classList.toggle("fork-overview-open");
        update();
      };
      var actions = main.querySelector(".episode-browser-actions") || main.querySelector(".actions");
      if (!actions) {
        actions = document.createElement("div");
        actions.className = "actions fork-more-actions";
        text.parentNode.insertBefore(actions, text.nextSibling);
      }
      actions.insertBefore(more, actions.querySelector(".fork-subtitle-action")); // subtitles stay last
    }
    more.textContent = open ? t("Less", "Weniger") : t("More", "Mehr");
  }
  // An opened text can be longer than the screen: up and down on "Less" page through it first
  // (on a person page the button stays in view meanwhile, style.css).
  // Person page: down from "More" goes to the first title, up from the titles back to "More"
  // (the app's own search by position misses the small button inside the text).
  var ROOM = 32;
  window.addEventListener(
    "keydown",
    function (event) {
      var down = event.keyCode === 40;
      if ((!down && event.keyCode !== 38) || !main.classList.contains("detail-page")) return;
      var active = document.activeElement,
        more = document.getElementById("fork-more"),
        person = main.classList.contains("fork-person-page"),
        text = overview();
      if (!more || !text || !active || (person && !text.forkBio)) return;
      var open = person ? text.forkBio.open : text.classList.contains("fork-overview-open"),
        // How far the end lies below the screen's edge (negative: above it).
        hidden = (person ? text : more).getBoundingClientRect().bottom - main.getBoundingClientRect().bottom + ROOM,
        target = null;
      if (open && active === more) {
        var step = Math.round(main.clientHeight * 0.5),
          by = down ? Math.min(step, hidden) : -Math.min(step, main.scrollTop);
        if (down ? by > 1 : by < 0) {
          event.preventDefault();
          event.stopPropagation();
          window.WholphinScroll.glide(main, "scrollTop", main.scrollTop + by);
          return;
        }
      }
      if (!person) return;
      var grid = main.querySelector(".fork-collection-movies .season-grid");
      if (!grid) return;
      if (down && active === more) target = grid.firstElementChild;
      if (!down && active.parentNode === grid) target = more;
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      target.focus({ preventScroll: true });
      if (target === more) main.scrollTop = open ? main.scrollTop + hidden : 0; // back at the end of the text
      else target.scrollIntoView({ block: "nearest" });
    },
    true,
  );
  // Pages and the episode shown in the season view change the text: check again shortly after.
  var timer = null;
  function later() {
    clearTimeout(timer);
    timer = setTimeout(update, 120);
  }
  new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++)
      if (records[i].target.id !== "fork-more" && (!records[i].target.closest || !records[i].target.closest("#fork-more"))) return later();
  }).observe(main, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", later);
})();
