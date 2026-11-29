/* Fork addition: "Coming soon" row on the home page, after "Continue watching".
   - Next episodes of the continuing series in the library, with their air date;
   - movies and series on the Plex watchlist that are not out yet.
   The dates come from Plex (signed-in Plex account, Settings → Movie data); without an account
   there is no row. Kept for 6 hours on this TV. Settings → Continue watching → "Coming soon".
   Uses the app's own cards and preview (window.WholphinUi, build patch).
   Written for Chromium 79 (webOS 6). */
(function () {
  "use strict";
  var KEY = "wholphin-fork-upcoming",
    CACHE_KEY = "wholphin-fork-upcoming-cache-2",
    CACHE_MS = 6 * 3600 * 1000,
    LIMIT = 24,
    PARALLEL = 6;

  var de = !window.wholphinI18n || window.wholphinI18n.lang !== "en";
  function t(en, german) {
    return de ? german : en;
  }
  function enabled() {
    try {
      return localStorage.getItem(KEY) !== "0";
    } catch (_) {
      return true;
    }
  }
  function session() {
    try {
      return JSON.parse(localStorage.getItem("wholphin-session"));
    } catch (_) {
      return null;
    }
  }
  function plex() {
    var p = window.WholphinPlex;
    return p && p.signedIn && p.signedIn() && p.metadata ? p : null;
  }

  // ---- dates ------------------------------------------------------------------------------
  var DAYS = de ? ["So.", "Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa."] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    MONTHS = de
      ? ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."]
      : ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function dateLabel(iso) {
    var d = new Date(iso + "T12:00:00"),
      now = new Date(),
      days = Math.round((Date.parse(iso + "T12:00:00") - Date.parse(today() + "T12:00:00")) / 86400000);
    if (days === 0) return t("Today", "Heute");
    if (days === 1) return t("Tomorrow", "Morgen");
    var text = de
      ? DAYS[d.getDay()] + ", " + d.getDate() + ". " + MONTHS[d.getMonth()]
      : DAYS[d.getDay()] + ", " + MONTHS[d.getMonth()] + " " + d.getDate();
    return d.getFullYear() !== now.getFullYear() ? text + " " + d.getFullYear() : text;
  }

  // ---- data ---------------------------------------------------------------------------------
  function jellyfin(s, path) {
    return fetch(s.server + path, {
      headers: {
        Authorization:
          'MediaBrowser Client="Wholphin", Device="TV", DeviceId="' +
          (localStorage.getItem("wholphin-device") || "") +
          '", Version="fork", Token="' +
          s.token +
          '"',
      },
      credentials: "omit",
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }
  function children(p, ratingKey) {
    return p.metadata(encodeURIComponent(ratingKey) + "/children").then(function (data) {
      return (data.MediaContainer || {}).Metadata || [];
    });
  }
  // Next episode of a Plex series still to come, or null.
  function nextEpisode(p, ratingKey, from) {
    return children(p, ratingKey).then(function (seasons) {
      seasons = seasons.filter(function (x) {
        return Number(x.index) > 0;
      });
      var last = seasons[seasons.length - 1];
      if (!last) return null;
      return children(p, last.ratingKey).then(function (episodes) {
        var next = episodes.find(function (e) {
          return (e.originallyAvailableAt || "") >= from;
        });
        return next ? { season: Number(last.index), episode: Number(next.index), title: next.title || "", date: next.originallyAvailableAt, summary: next.summary || "" } : null;
      });
    });
  }
  // Runs `jobs` (functions returning promises) with at most PARALLEL at once.
  function pool(jobs) {
    var results = [],
      i = 0;
    function worker() {
      if (i >= jobs.length) return Promise.resolve();
      var n = i++;
      return jobs[n]()
        .then(
          function (r) {
            results[n] = r;
          },
          function () {},
        )
        .then(worker);
    }
    var workers = [];
    for (var w = 0; w < PARALLEL; w++) workers.push(worker());
    return Promise.all(workers).then(function () {
      return results;
    });
  }

  function collect(s, p) {
    var from = today();
    var series = jellyfin(
      s,
      "/Users/" + encodeURIComponent(s.user) + "/Items?IncludeItemTypes=Series&Recursive=true&Fields=Status,ProviderIds,Overview&Limit=2000",
    ).then(function (data) {
      var list = (data.Items || []).filter(function (x) {
        return x.Status === "Continuing" && x.ProviderIds && x.ProviderIds.Tmdb;
      });
      return pool(
        list.map(function (x) {
          return function () {
            return p
              .match({ media_type: "tv", id: x.ProviderIds.Tmdb })
              .then(function (rk) {
                return nextEpisode(p, rk, from);
              })
              .then(function (next) {
                if (!next) return null;
                return {
                  kind: "episode",
                  date: next.date,
                  seriesId: x.Id,
                  seriesName: x.Name,
                  tag: x.ImageTags && x.ImageTags.Primary,
                  // The series description of the library is German; Plex often has English only.
                  overview: x.Overview || next.summary || "",
                  season: next.season,
                  episode: next.episode,
                  title: next.title,
                  tmdb: String(x.ProviderIds.Tmdb),
                };
              });
          };
        }),
      );
    });
    var watch = p.watchlist().then(function (items) {
      return pool(
        items.map(function (w) {
          return function () {
            if (w.type === "movie") {
              return Promise.resolve(
                w.date && w.date >= from
                  ? { kind: "movie", date: w.date, ratingKey: w.ratingKey, title: w.title, year: w.year, thumb: w.thumb, art: w.art, overview: w.summary, tmdb: w.tmdb }
                  : null,
              );
            }
            return nextEpisode(p, w.ratingKey, from).then(function (next) {
              return next
                ? { kind: "show", date: next.date, ratingKey: w.ratingKey, title: w.title, thumb: w.thumb, art: w.art, overview: next.summary || w.summary, season: next.season, episode: next.episode, episodeTitle: next.title, tmdb: w.tmdb }
                : null;
            });
          };
        }),
      );
    });
    return Promise.all([series, watch]).then(function (parts) {
      var all = parts[0].concat(parts[1]).filter(Boolean),
        seen = {};
      // A series of the library that is also on the watchlist counts once.
      all = all.filter(function (x) {
        var k = (x.kind === "movie" ? "m" : "s") + (x.tmdb || x.ratingKey || x.seriesId);
        if (seen[k]) return false;
        seen[k] = 1;
        return true;
      });
      all.sort(function (a, b) {
        return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
      });
      return all.slice(0, LIMIT);
    });
  }

  var loading = null;
  function upcoming() {
    var s = session(),
      p = plex();
    if (!s || !s.token || !p) return Promise.resolve([]);
    try {
      var cached = JSON.parse(localStorage.getItem(CACHE_KEY));
      if (cached && cached.user === s.user && Date.now() - cached.at < CACHE_MS && cached.from === today()) return Promise.resolve(cached.list);
    } catch (_) {}
    if (loading) return loading;
    loading = collect(s, p)
      .then(function (list) {
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), from: today(), user: s.user, list: list }));
        } catch (_) {}
        return list;
      })
      .catch(function () {
        return [];
      })
      .then(function (list) {
        loading = null;
        return list;
      });
    return loading;
  }

  // ---- row ------------------------------------------------------------------------------------
  // Items shaped like the app's own, so its cards and preview show them.
  function asItem(x) {
    var when = dateLabel(x.date);
    if (x.kind === "episode")
      return {
        Id: x.seriesId,
        SeriesId: x.seriesId,
        Type: "Series",
        SeriesName: x.seriesName,
        Name: when + (x.title && !/^(Episode|Folge) \d+$/.test(x.title) ? " · " + x.title : ""),
        ParentIndexNumber: x.season,
        IndexNumber: x.episode,
        ImageTags: x.tag ? { Primary: x.tag } : {},
        SeriesPrimaryImageTag: x.tag,
        Overview: x.overview || " ",
      };
    if (x.kind === "show")
      return {
        Id: "plex-" + x.ratingKey,
        Type: "Series",
        SeriesName: x.title,
        Name: when,
        ParentIndexNumber: x.season,
        IndexNumber: x.episode,
        ImageTags: {},
        Overview: x.overview || " ",
        forkPoster: x.thumb,
        forkUpcoming: x,
      };
    return {
      Id: "plex-" + x.ratingKey,
      Type: "Movie",
      Name: x.title,
      ProductionYear: when,
      ImageTags: {},
      Overview: x.overview || " ",
      forkPoster: x.thumb,
      forkUpcoming: x,
    };
  }
  // Movies and series not in the library: their information page (with a TMDB key), else a note.
  function openPlexTitle(item) {
    var x = item.forkUpcoming;
    if (!x) return;
    var tmdbKey = "";
    try {
      tmdbKey = (localStorage.getItem("wholphin-fork-tmdb-key") || "").trim();
    } catch (_) {}
    if (x.tmdb && window.WholphinTmdbInfo && tmdbKey)
      return window.WholphinTmdbInfo({ media_type: x.kind === "movie" ? "movie" : "tv", id: x.tmdb, title: x.title, name: x.title });
    if (!window.WholphinDialog) return;
    window.WholphinDialog({
      title: x.title,
      text:
        (x.kind === "movie" ? t("In cinemas or available from ", "Erscheint am ") : t("Next episode ", "Nächste Folge ") + "S" + x.season + " E" + x.episode + t(" on ", " am ")) +
        dateLabel(x.date) +
        (x.overview ? "\n\n" + x.overview : ""),
      buttons: [{ label: "OK" }],
    });
  }
  function posters(grid) {
    Array.prototype.forEach.call(grid.querySelectorAll(".card"), function (card) {
      var item = card.item;
      if (!item || !item.forkPoster || card.forkPosterDone) return;
      card.forkPosterDone = true;
      var art = card.querySelector(".art");
      if (!art) return;
      var img = art.querySelector("img");
      if (!img) {
        img = document.createElement("img");
        img.alt = "";
        art.insertBefore(img, art.firstChild.nextSibling);
      }
      img.removeAttribute("data-src");
      img.style.visibility = "";
      img.src = item.forkPoster;
    });
  }

  var building = false;
  function mount() {
    var rows = document.getElementById("home-rows");
    if (!rows || !enabled() || !plex() || !window.WholphinUi || building) return;
    if (rows.querySelector('[data-row="fork-upcoming"]')) return;
    var anchor = rows.querySelector('[data-row="continue"]');
    building = true;
    upcoming().then(function (list) {
      building = false;
      if (!list.length || !rows.isConnected || rows.querySelector('[data-row="fork-upcoming"]')) return;
      var section = document.createElement("section");
      section.className = "home-row";
      section.dataset.row = "fork-upcoming";
      var h = document.createElement("h2");
      h.setAttribute("data-no-i18n", "");
      h.textContent = t("Coming soon", "Bald verfügbar");
      section.appendChild(h);
      var grid = document.createElement("div");
      grid.className = "rail poster";
      grid.setAttribute("data-no-i18n", "");
      section.appendChild(grid);
      var ui = window.WholphinUi;
      // Library series open their page; the others their information page.
      var items = list.map(asItem);
      items.forEach(function (item) {
        ui.cards([item], grid, "poster", grid, item.forkUpcoming ? openPlexTitle : null);
      });
      posters(grid);
      var after = anchor && anchor.isConnected ? anchor : null;
      rows.insertBefore(section, after ? after.nextSibling : rows.firstChild);
    });
  }
  var main = document.getElementById("main");
  if (main)
    new MutationObserver(function () {
      if (main.classList.contains("home-page")) mount();
    }).observe(main, { childList: true, subtree: true });

  // ---- setting ----------------------------------------------------------------------------
  function mountSetting() {
    var area = document.getElementById("fork-continue-settings");
    if (!area || document.getElementById("fork-upcoming-row")) return;
    var row = document.createElement("button");
    row.className = "setting-row";
    row.id = "fork-upcoming-row";
    row.setAttribute("data-no-i18n", "");
    row.innerHTML =
      '<span class="setting-copy"><span class="setting-title"></span><span class="setting-description"></span></span><span class="setting-value"></span>';
    row.querySelector(".setting-title").textContent = t("Coming soon", "Bald verfügbar");
    row.querySelector(".setting-description").textContent = t(
      "Row on the home page with the next episodes of your series and upcoming titles of your Plex watchlist. Needs a Plex account (Movie data).",
      "Zeile auf der Startseite mit den nächsten Folgen deiner Serien und kommenden Titeln deiner Plex-Merkliste. Braucht ein Plex-Konto (Filmdaten).",
    );
    function render() {
      var v = enabled() ? t("On", "Ein") : t("Off", "Aus");
      row.querySelector(".setting-value").textContent = v;
      row.setAttribute("aria-label", t("Coming soon", "Bald verfügbar") + ": " + v);
    }
    row.onclick = function () {
      try {
        localStorage.setItem(KEY, enabled() ? "0" : "1");
      } catch (_) {}
      render();
    };
    render();
    area.appendChild(row);
  }
  if (main) new MutationObserver(mountSetting).observe(main, { childList: true, subtree: true });
})();
