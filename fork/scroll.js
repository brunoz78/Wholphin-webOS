/* Fork addition: scrolling as in Plex.
   - Home: the chosen card always stays at the left of its row and the row glides there; moving
     down glides the chosen row to the top and fades out the rows above it. A row of a library
     ends with «Show all», which opens that library.
   - Library: the chosen row stays at the height of the first row, only the posters move.
   The app's focusContent() asks WholphinScroll.handles(node) and then lets run(node) scroll
   (build patch in fork/build.mjs). Written for Chromium 79 (webOS 6). */
(function () {
  "use strict";
  var DURATION = 300,
    SIDE = 16; // left padding of a row (.rail) when the style sheet gives none

  var de = !window.wholphinI18n || window.wholphinI18n.lang !== "en";
  function t(en, german) {
    return de ? german : en;
  }

  // ---- sliding rows ---------------------------------------------------------------------------
  // Home rows don't scroll: their cards are shifted (transform, CSS transition), which the TV's
  // graphics chip animates smoothly; scrolling frame by frame stuttered on the TVs.
  // `to`: the card's place in the row (offsetLeft, unaffected by the shift) minus the row's padding.
  function slide(rail, to) {
    if (rail.scrollLeft) rail.scrollLeft = 0;
    var x = Math.max(0, Math.round(to));
    rail.style.setProperty("--fork-x", x + "px");
  }

  // ---- gliding scroll -------------------------------------------------------------------------
  var running = typeof WeakMap === "function" ? new WeakMap() : null;
  function ease(x) {
    return 1 - Math.pow(1 - x, 3);
  }
  function glide(box, prop, target) {
    var max = prop === "scrollLeft" ? box.scrollWidth - box.clientWidth : box.scrollHeight - box.clientHeight;
    target = Math.max(0, Math.min(Math.round(target), Math.max(0, max)));
    var from = box[prop],
      key = prop === "scrollLeft" ? "x" : "y",
      state = running && running.get(box);
    if (!state) {
      state = {};
      if (running) running.set(box, state);
    }
    if (state[key]) cancelAnimationFrame(state[key]);
    if (Math.abs(target - from) < 1) return;
    var start = null;
    function step(now) {
      if (start === null) start = now;
      var p = Math.min(1, (now - start) / DURATION);
      box[prop] = from + (target - from) * ease(p);
      state[key] = p < 1 ? requestAnimationFrame(step) : 0;
    }
    state[key] = requestAnimationFrame(step);
  }

  // ---- which focus moves are handled ------------------------------------------------------------
  function homeRail(node) {
    var rows = document.getElementById("home-rows");
    return rows && rows.contains(node) && node.closest(".rail") ? rows : null;
  }
  // Library pages: the library itself, its tabs (collections, genres) and lists such as the watchlist.
  function isLibrary(main) {
    return main.classList.contains("library-page") || main.classList.contains("tv-library-page");
  }
  function libraryGrid(node) {
    var main = document.getElementById("main");
    return main && isLibrary(main) && node.classList && node.classList.contains("card") && node.closest(".grid")
      ? main
      : null;
  }
  // Any other row (episodes, cast, similar titles): only moved when the card leaves it, but with
  // room for the focus frame (the browser's own scrolling stopped at the edge and cut the frame).
  function otherRail(node) {
    var main = document.getElementById("main");
    // The cast row: Chromium 79 did not scroll it for a card half outside (scrollIntoView did nothing).
    return main && main.contains(node) && !homeRail(node) && node.closest(".rail, .cast-row");
  }
  function handles(node) {
    return !!(node && (homeRail(node) || libraryGrid(node) || otherRail(node)));
  }
  var ROOM = 24;
  function nearest(box, prop, start, end, lower, upper) {
    if (start < lower + ROOM) glide(box, prop, box[prop] - (lower + ROOM - start));
    else if (end > upper - ROOM) glide(box, prop, box[prop] + (end - (upper - ROOM)));
  }

  function run(node) {
    if (!handles(node)) return false;
    var rows = homeRail(node);
    if (rows) {
      var rail = node.closest(".rail"),
        section = node.closest("section");
      slide(rail, node.offsetLeft - (parseFloat(getComputedStyle(rail).paddingLeft) || SIDE));
      if (section) {
        glide(rows, "scrollTop", rows.scrollTop + section.getBoundingClientRect().top - rows.getBoundingClientRect().top - 8);
        var above = true;
        Array.prototype.forEach.call(rows.children, function (s) {
          if (s === section) above = false;
          if (s.classList) s.classList.toggle("fork-above", above);
        });
      }
      return true;
    }
    var other = otherRail(node);
    if (other) {
      var r = node.getBoundingClientRect(),
        rb = other.getBoundingClientRect(),
        page = document.getElementById("main"),
        pb = page.getBoundingClientRect();
      nearest(other, "scrollLeft", r.left, r.right, rb.left, rb.right);
      // Near the top of the page (cast, photo, buttons above): show the page from its top.
      if (r.bottom - pb.top + page.scrollTop < page.clientHeight - ROOM) glide(page, "scrollTop", 0);
      else nearest(page, "scrollTop", r.top, r.bottom, pb.top, pb.bottom);
      return true;
    }
    var firstGrid = libraryGrid(node) && node.closest(".grid") === libraryGrid(node).querySelector(".grid");
    if (!firstGrid) {
      // A further grid below the library (watchlist «Not in your library yet»): just keep it in view.
      var lp = document.getElementById("main"),
        cr = node.getBoundingClientRect(),
        lb = lp.getBoundingClientRect();
      nearest(lp, "scrollTop", cr.top, cr.bottom, lb.top, lb.bottom);
      return true;
    }
    var main = libraryGrid(node),
      grid = node.closest(".grid"),
      // The library is a virtual list: an empty spacer before the grid stands for the rows above,
      // so the list starts at the top of the grid's parent.
      // A grid right inside <main> (watchlist) has no such spacer: its own top counts.
      holder = grid.parentNode === main ? grid : grid.parentNode,
      mainTop = main.getBoundingClientRect().top,
      start = holder.getBoundingClientRect().top - mainTop + main.scrollTop + (parseFloat(getComputedStyle(grid).paddingTop) || 0),
      top = node.getBoundingClientRect().top - mainTop + main.scrollTop;
    // The chosen row takes the place of the first row: scrolled by its distance from it.
    glide(main, "scrollTop", top - start);
    return true;
  }
  window.WholphinScroll = { handles: handles, run: run, glide: glide };

  // Libraries and collections show the background picture of the chosen title, as Home does.
  document.addEventListener("focusin", function (e) {
    var card = e.target,
      main = document.getElementById("main");
    if (!main || !isLibrary(main) || !card.classList || !card.classList.contains("card") || !card.item) return;
    if (!window.WholphinUi || !window.WholphinUi.setBackdrop) return;
    var item = card.item;
    if (item.BackdropImageTags && item.BackdropImageTags.length) return window.WholphinUi.setBackdrop(item);
    // A collection mostly has no picture of its own: the one of its first title instead.
    if (item.Type === "BoxSet" || item.Type === "Folder") return collectionBackdrop(item);
    window.WholphinUi.setBackdrop(item);
  });
  var collectionPictures = {};
  function collectionBackdrop(item) {
    var ui = window.WholphinUi,
      known = collectionPictures[item.Id];
    var found = known
      ? Promise.resolve(known)
      : ui
          .api("/Users/" + encodeURIComponent(ui.user()) + "/Items", {
            ParentId: item.Id,
            Recursive: true,
            ImageTypes: "Backdrop",
            Limit: 1,
            SortBy: "ProductionYear,SortName",
          })
          .then(function (data) {
            var first = (data.Items || [])[0] || item;
            collectionPictures[item.Id] = first;
            return first;
          });
    found
      .then(function (picture) {
        var active = document.activeElement;
        if (active && active.item === item) window.WholphinUi.setBackdrop(picture);
      })
      .catch(function () {});
  }

  // Background pictures cross-fade (0.3 s): the old picture stays until the new one has loaded,
  // then one fades out while the other fades in. Without a new picture the old one fades out.
  (function () {
    var backdrop = document.getElementById("backdrop");
    if (!backdrop || !window.MutationObserver) return;
    // A canvas copy: the app releases the picture's data once loaded, so its address can't be reused.
    var old = document.createElement("canvas");
    old.id = "fork-backdrop-old";
    old.setAttribute("aria-hidden", "true");
    function copy() {
      var w = backdrop.naturalWidth,
        h = backdrop.naturalHeight,
        W = window.innerWidth,
        H = window.innerHeight;
      if (!w || !h) return false;
      old.width = W;
      old.height = H;
      var scale = Math.max(W / w, H / h),
        dw = w * scale,
        dh = h * scale;
      try {
        old.getContext("2d").drawImage(backdrop, (W - dw) / 2, (H - dh) / 2, dw, dh);
      } catch (_) {
        return false;
      }
      return true;
    }
    backdrop.parentNode.insertBefore(old, backdrop.nextSibling);
    var shown = !backdrop.hidden && backdrop.getAttribute("src"),
      giveUp = 0;
    function fadeOld() {
      clearTimeout(giveUp);
      old.style.transition = "opacity 0.3s ease";
      old.style.opacity = "0";
    }
    new MutationObserver(function () {
      var visible = !backdrop.hidden && backdrop.getAttribute("src");
      if (shown && !visible) {
        // The picture is going: keep a copy in front until its successor is there.
        old.style.transition = "none";
        old.style.opacity = copy() ? "0.9" : "0";
        clearTimeout(giveUp);
        if (!backdrop.getAttribute("src")) fadeOld();
        else giveUp = setTimeout(fadeOld, 1500);
      } else if (visible && visible !== shown) fadeOld();
      shown = visible ? backdrop.currentSrc || visible : null;
    }).observe(backdrop, { attributes: true, attributeFilter: ["hidden", "src"] });
  })();

  // The folded menu shows its first entries only: leaving it, its list goes back to the top.
  document.addEventListener("focusin", function (e) {
    var nav = document.querySelector("nav");
    if (nav && !nav.contains(e.target) && nav.scrollTop) nav.scrollTop = 0;
  });

  // The clock stays at the top right while a page scrolls (e.g. the filmography of a person):
  // once content slides below it, it gets a dark background so it stays readable and the
  // poster behind it is not covered by bare digits.
  document.addEventListener(
    "scroll",
    function (e) {
      var node = e.target,
        main = document.querySelector("main");
      if (!main || !node || node.nodeType !== 1 || !main.contains(node)) return;
      document.body.classList.toggle("fork-clock-over", node.scrollTop > 40);
    },
    true,
  );
  window.addEventListener("hashchange", function () {
    document.body.classList.remove("fork-clock-over");
  });

  // Up and down on Home land on the card at the left of the other row (its first card unless
  // that row was moved), not on the card straight above or below.
  window.addEventListener(
    "keydown",
    function (e) {
      var key = e.keyCode;
      if (key !== 38 && key !== 40) return;
      var node = document.activeElement,
        rows = node && homeRail(node);
      if (!rows) return;
      var section = node.closest("section"),
        next = section;
      do next = key === 40 ? next.nextElementSibling : next.previousElementSibling;
      while (next && (next.hidden || !next.querySelector(".rail .card")));
      if (!next) return;
      var rail = next.querySelector(".rail"),
        left = rail.getBoundingClientRect().left + (parseFloat(getComputedStyle(rail).paddingLeft) || SIDE),
        target = null;
      Array.prototype.some.call(rail.querySelectorAll(".card"), function (card) {
        target = card;
        return card.getBoundingClientRect().right > left + 20;
      });
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      target.focus({ preventScroll: true });
      run(target);
    },
    true,
  );

  // ---- «Show all» at the end of a library row --------------------------------------------------
  function seeAll(rail) {
    var section = rail.closest("section"),
      key = section && section.dataset.row,
      match = key && /^(?:latest|released):(.+)$/.exec(key);
    if (!match || rail.querySelector(".fork-see-all") || !rail.querySelector(".card")) return;
    var id = match[1],
      card = document.createElement("button");
    card.type = "button";
    card.className = "card fork-see-all";
    card.setAttribute("data-no-i18n", "");
    var art = document.createElement("div");
    art.className = "art";
    var label = document.createElement("span");
    label.textContent = t("Show all", "Alle anzeigen");
    art.appendChild(label);
    card.appendChild(art);
    card.setAttribute("aria-label", label.textContent);
    card.onclick = function () {
      var nav = document.querySelector('nav [data-nav="' + id + '"]') || document.querySelector('[data-nav="' + id + '"]');
      if (nav) nav.click();
    };
    rail.appendChild(card);
  }
  function scan() {
    var rows = document.getElementById("home-rows");
    if (!rows) return;
    Array.prototype.forEach.call(rows.querySelectorAll(".rail"), seeAll);
  }
  new MutationObserver(scan).observe(document.getElementById("main") || document.body, { childList: true, subtree: true });
})();
