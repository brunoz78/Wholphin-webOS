/* Fork addition: a biography for people without one in Jellyfin.
   TMDB often has no text in the library's language and Jellyfin then leaves the field empty.
   In that case the person page asks, one after the other:
   1. the German Wikipedia (German interface only): introduction, plus the start of the "Leben"
      section when the introduction is short; the article is found by the IMDb or TMDB number,
      so namesakes are not mixed up
   2. the English TMDB text through the Jellyfin server (its search is for administrators only)
   3. the English TMDB text with the key from Settings → "Movie data", when there is one
   Nothing is changed on the server. The person page calls window.WholphinBiography (build patch).
   Written for Chromium 79 (webOS 6). */
(function () {
  "use strict";
  var de = !window.wholphinI18n || window.wholphinI18n.lang !== "en",
    ENOUGH = 700,
    MOST = 2500,
    cache = {};

  function json(url, options) {
    var controller = new AbortController(),
      timer = setTimeout(function () {
        controller.abort();
      }, 8000);
    options = options || {};
    options.credentials = "omit";
    options.signal = controller.signal;
    return fetch(url, options)
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  // Wikimedia turns down several requests within seconds (429): try once more a little later.
  function patient(url) {
    return json(url).catch(function () {
      return new Promise(function (resolve) {
        setTimeout(resolve, 4000);
      }).then(function () {
        return json(url);
      });
    });
  }
  // Texts from Wikipedia stay on this device for 60 days (the last 100), so that people opened
  // again need no request.
  var STORE = "wholphin-fork-biographies";
  function stored() {
    try {
      var list = JSON.parse(localStorage.getItem(STORE));
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  }
  function remember(id, text) {
    var list = stored().filter(function (entry) {
      return entry.id !== id;
    });
    list.push({ id: id, at: Date.now(), text: text });
    try {
      localStorage.setItem(STORE, JSON.stringify(list.slice(-100)));
    } catch (_) {} // storage full: just not remembered
  }
  function recall(id) {
    var hit = stored().filter(function (entry) {
      return entry.id === id && Date.now() - entry.at < 60 * 86400000;
    })[0];
    return hit ? hit.text : "";
  }

  // Plain text of an article ("== Leben ==" marks the sections) → a few paragraphs.
  function excerpt(article) {
    var out = [],
      length = 0,
      lines = String(article || "").split("\n"),
      inLife = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim(),
        heading = /^(=+)\s*(.*?)\s*=+$/.exec(line);
      if (heading) {
        if (heading[1].length > 2) continue;
        if (inLife || length >= ENOUGH || !/leben|biogra|karriere|werdegang|laufbahn|herkunft/i.test(heading[2])) break;
        inLife = true;
        continue;
      }
      if (!line) continue;
      if (inLife && (length >= ENOUGH || length + line.length > MOST)) break;
      out.push(line);
      length += line.length;
    }
    return out.join("\n");
  }
  function wikipedia(ids) {
    var imdb = /^nm\d+$/.test(ids.Imdb || "") && ids.Imdb,
      tmdb = /^\d+$/.test(ids.Tmdb || "") && ids.Tmdb;
    if (!de || (!imdb && !tmdb)) return Promise.resolve("");
    var known = recall(imdb || tmdb);
    if (known) return Promise.resolve(known);
    // Wikidata knows which article belongs to the number.
    return patient(
      "https://query.wikidata.org/sparql?format=json&query=" +
        encodeURIComponent('SELECT ?name WHERE { ?p wdt:' + (imdb ? 'P345 "' + imdb : 'P4985 "' + tmdb) + '". ?a schema:about ?p; schema:isPartOf <https://de.wikipedia.org/>; schema:name ?name } LIMIT 1'),
    )
      .then(function (data) {
        var hit = data.results && data.results.bindings && data.results.bindings[0];
        return hit && hit.name && hit.name.value;
      })
      .then(function (title) {
        if (!title) return "";
        return patient("https://de.wikipedia.org/w/api.php?format=json&formatversion=2&origin=*&action=query&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1&titles=" + encodeURIComponent(title)).then(function (data) {
          var page = data.query && data.query.pages && data.query.pages[0],
            text = excerpt(page && page.extract);
          if (!text) return "";
          text += "\nQuelle: Wikipedia";
          remember(imdb || tmdb, text);
          return text;
        });
      });
  }

  function throughServer(person, ids) {
    var s = null;
    try {
      s = JSON.parse(localStorage.getItem("wholphin-session"));
    } catch (_) {}
    if (!s || !s.token || !ids.Tmdb) return Promise.resolve("");
    return json(s.server + "/Items/RemoteSearch/Person", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: 'MediaBrowser Client="Wholphin", Device="LG TV", DeviceId="' + (localStorage.getItem("wholphin-device") || "") + '", Version="fork", Token="' + s.token + '"',
      },
      body: JSON.stringify({
        SearchInfo: { Name: person.Name, ProviderIds: { Tmdb: ids.Tmdb }, MetadataLanguage: "en", MetadataCountryCode: "US" },
        SearchProviderName: "TheMovieDb",
        IncludeDisabledProviders: true,
      }),
    }).then(function (list) {
      return (list && list[0] && list[0].Overview) || "";
    });
  }
  function withKey(ids) {
    var key = (localStorage.getItem("wholphin-fork-tmdb-key") || "").trim(),
      bearer = key.length > 40;
    if (!key || !ids.Tmdb) return Promise.resolve("");
    return json("https://api.themoviedb.org/3/person/" + encodeURIComponent(ids.Tmdb) + "?language=en-US" + (bearer ? "" : "&api_key=" + encodeURIComponent(key)), {
      headers: bearer ? { Authorization: "Bearer " + key } : {},
    }).then(function (data) {
      return data.biography || "";
    });
  }

  // Resolves to the text, "" when there is none; a source that fails counts as empty.
  window.WholphinBiography = function (person) {
    if (cache[person.Id]) return cache[person.Id];
    var raw = person.ProviderIds || {},
      ids = { Imdb: raw.Imdb || raw.imdb, Tmdb: raw.Tmdb || raw.tmdb },
      failed = false;
    function attempt(source) {
      return function (text) {
        if (text) return text;
        return source().catch(function () {
          failed = true;
          return "";
        });
      };
    }
    return (cache[person.Id] = attempt(function () { return wikipedia(ids); })("")
      .then(attempt(function () { return throughServer(person, ids); }))
      .then(attempt(function () { return withKey(ids); }))
      .then(function (text) {
        text = String(text).trim();
        if (failed) delete cache[person.Id]; // a source did not answer: try again next time
        return text;
      }));
  };
})();
