// Fork addition: builds the LG webOS app as "Wholphin" with German UI.
// Runs the original build unchanged, then adds the translation and the branding
// to dist/webos only, so the sources of the original stay untouched.
//   node fork/build.mjs            build dist/webos
//   node fork/build.mjs --package  also create the .ipk (needs ares-package)
import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
  fork = path.join(root, "fork"),
  out = path.join(root, "dist/webos"),
  APP_ID = "ch.brunoz78.wholphin";

function run(cmd, args, shell) {
  // Windows can start the ares-*.cmd scripts only through the shell.
  const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", shell: !!shell });
  if (r.error) throw r.error;
  if (r.status !== 0) process.exit(r.status || 1);
}

run(process.execPath, ["tools/build.mjs", "webos"]);

// Translation data: German, plus English with the Wholphin name only.
const de = JSON.parse(await fs.readFile(path.join(fork, "i18n/de.json"), "utf8")),
  strings = JSON.parse(await fs.readFile(path.join(fork, "i18n/strings.json"), "utf8")),
  en = { strings: {}, rules: [["Ember for Jellyfin · v([\\d.]+)", "Wholphin for Jellyfin · v$1"]] };
for (const k of Object.keys(strings))
  if (/\bEmber\b/.test(k) && !/ · v\d/.test(k)) en.strings[k] = k.replace(/\bEmber\b/g, "Wholphin");
// Release name shown in the playback information: the workflow passes the release tag,
// a local build is marked as such.
const version = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8")).version,
  stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 12),
  release = process.env.FORK_RELEASE || `v${version}.local${stamp}`;
await fs.writeFile(
  path.join(out, "i18n-data.js"),
  "window.WHOLPHIN_I18N = " + JSON.stringify({ de: { strings: de.strings, rules: de.rules }, en }) + ";\n" +
    "window.WHOLPHIN_RELEASE = " + JSON.stringify(release) + ";\n",
);
await fs.copyFile(path.join(fork, "i18n/i18n.js"), path.join(out, "i18n.js"));
await fs.copyFile(path.join(fork, "subtitles/pgs.js"), path.join(out, "pgs.js"));
await fs.copyFile(path.join(fork, "playback/codecs.js"), path.join(out, "codecs.js"));
await fs.copyFile(path.join(fork, "playback/stats.js"), path.join(out, "stats.js"));
await fs.copyFile(path.join(fork, "playback/startinfo.js"), path.join(out, "startinfo.js"));
await fs.copyFile(path.join(fork, "upcoming.js"), path.join(out, "upcoming.js"));
await fs.copyFile(path.join(fork, "login.js"), path.join(out, "login.js"));
await fs.copyFile(path.join(fork, "nav.js"), path.join(out, "nav.js"));
await fs.copyFile(path.join(fork, "extras.js"), path.join(out, "extras.js"));
await fs.copyFile(path.join(fork, "dialog.js"), path.join(out, "dialog.js"));
await fs.copyFile(path.join(fork, "exit.js"), path.join(out, "exit.js"));
await fs.copyFile(path.join(fork, "overview.js"), path.join(out, "overview.js"));
await fs.copyFile(path.join(fork, "filmography.js"), path.join(out, "filmography.js"));
await fs.copyFile(path.join(fork, "biography.js"), path.join(out, "biography.js"));
await fs.copyFile(path.join(fork, "plex.js"), path.join(out, "plex.js"));
await fs.copyFile(path.join(fork, "continue.js"), path.join(out, "continue.js"));
await fs.copyFile(path.join(fork, "scroll.js"), path.join(out, "scroll.js"));
await fs.copyFile(path.join(fork, "trailer.js"), path.join(out, "trailer.js"));
await fs.copyFile(path.join(fork, "navicons.js"), path.join(out, "navicons.js"));
await fs.copyFile(path.join(fork, "playback/theme.js"), path.join(out, "theme.js"));
await fs.copyFile(path.join(fork, "style.css"), path.join(out, "fork.css"));

// Page: load the translation before the app, show the Wholphin name.
let html = await fs.readFile(path.join(out, "index.html"), "utf8");
const hook = '<script src="core.js"></script>',
  appHook = '<script src="app.js"></script>';
if (!html.includes(hook) || !html.includes(appHook)) throw new Error("index.html changed: script hooks of the fork not found");
html = html
  .replace(hook, '<script src="i18n-data.js"></script>\n    <script src="i18n.js"></script>\n    ' + hook)
  // PGS subtitles and AV1 hook into WholphinCore, so they load after core.js and before app.js.
  // continue.js too: the app asks it for the date limit of "Continue watching" on its first request.
  .replace(
    appHook,
    '<script src="pgs.js"></script>\n    <script src="codecs.js"></script>\n    <script src="login.js"></script>\n    <script src="navicons.js"></script>\n    <script src="continue.js"></script>\n    ' + appHook +
      '\n    <script src="stats.js"></script>\n    <script src="startinfo.js"></script>\n    <script src="dialog.js"></script>\n    <script src="nav.js"></script>\n    <script src="extras.js"></script>\n    <script src="exit.js"></script>\n    <script src="overview.js"></script>\n    <script src="biography.js"></script>\n    <script src="filmography.js"></script>\n    <script src="plex.js"></script>\n    <script src="scroll.js"></script>\n    <script src="trailer.js"></script>\n    <script src="upcoming.js"></script>',
  )
  // Theme music must exist before the app opens its first page.
  .replace(
    appHook,
    '<script src="theme.js"></script>\n    ' + appHook,
  )
  .replace('<link rel="stylesheet" href="style.css" />', '<link rel="stylesheet" href="style.css" /><link rel="stylesheet" href="fork.css" />')
  .replace(/<title>[^<]*<\/title>/, "<title>Wholphin</title>")
  .replace("<strong>Ember</strong>", "<strong>Wholphin</strong>");
await fs.writeFile(path.join(out, "index.html"), html);

// Code patches on the built copy. Each one fails the build if the original code moved,
// so a change of the original is noticed instead of silently dropping the feature.
async function patch(file, from, to, why) {
  const p = path.join(out, file),
    // Line ends depend on the checkout (Windows: CRLF); multi-line anchors are written with \n.
    code = (await fs.readFile(p, "utf8")).replace(/\r\n/g, "\n");
  if (!code.includes(from)) throw new Error(`Patch "${why}" no longer fits ${file}`);
  await fs.writeFile(p, code.replace(from, to));
}
// A request cancelled on purpose (next episode, leaving a page) is no error: its text stayed in the
// status line at the top until the next message ("signal is aborted without reason" on Fire TV).
await patch(
  "app.js",
  '        message(error.message || "Something went wrong.");',
  '        if (error && error.name === "AbortError") return;\n        message(error.message || "Something went wrong.");',
  "cancelled requests are no error",
);
// Profiles need the Bonfire plugin on the server. Without it the profile page was a trap: Back
// reloaded it and only "Sign out" led away. Back (and a button) now return to Home, and the
// settings show "Switch profile" only when Bonfire answered.
await patch(
  "app.js",
  '    if (main.classList.contains("profiles-page")) return profilesPage();',
  '    if (main.classList.contains("profiles-page"))\n' +
    '      return main.querySelector(".profile-card") ? profilesPage() : go(function () { return home(); });',
  "Back leaves a profile page without profiles",
);
await patch(
  "app.js",
  '      button("Retry profiles", profilesPage, content);\n      button("Sign out", signOut, content);\n    }\n    if (!valid()) return;',
  '      button("Retry profiles", profilesPage, content);\n      button("Back", function () { return go(function () { return home(); }); }, content);\n      button("Sign out", signOut, content);\n    }\n    if (!valid()) return;',
  "way back from a profile page without Bonfire",
);
await patch(
  "app.js",
  '    row(\n      profile,\n      "Switch profile",',
  '    if (bonfireAvailable) row(\n      profile,\n      "Switch profile",',
  "Switch profile only with Bonfire",
);
// Season view: the episode row scrolled by the browser's rule and cut the frame of the first episode.
await patch(
  "app.js",
  '      card.scrollIntoView({ block: "nearest", inline: "nearest" });\n      main.scrollTop = 0;',
  '      if (window.WholphinScroll && window.WholphinScroll.handles(card)) window.WholphinScroll.run(card);\n' +
    '      else card.scrollIntoView({ block: "nearest", inline: "nearest" });\n      main.scrollTop = 0;',
  "episode row keeps room for the frame",
);
// Collections show their films right below the description: no extra "Browse" step.
await patch(
  "app.js",
  '    } else if (item.IsFolder || item.Type === "BoxSet") {\n      button(\n        "Browse " + item.Name,',
  '    } else if (item.Type === "BoxSet") {\n' +
    '      var boxActions = actions;\n' +
    '      collectionShuffle(actions, id);\n' +
    '      api("/Users/" + session.user + "/Items", { ParentId: id, Fields: "PrimaryImageAspectRatio,ProductionYear", SortBy: "ProductionYear,SortName", EnableUserData: true })\n' +
    '        .then(function (data) {\n' +
    '          if (!boxActions.isConnected) return;\n' +
    '          var films = (data && data.Items) || [];\n' +
    '          if (!films.length) return;\n' +
    '          if (!(item.BackdropImageTags && item.BackdropImageTags.length)) {\n' +
    '            var withPicture = films.find(function (f) { return f.BackdropImageTags && f.BackdropImageTags.length; });\n' +
    '            if (withPicture) setBackdrop(withPicture);\n' +
    '          }\n' +
    '          var box = el("section", null, main);\n' +
    '          box.className = "fork-collection-items";\n' +
    '          el("h2", "Movies", box);\n' +
    '          var filmRow = cards(films, box, "portrait");\n' +
    '          var top = main.scrollTop;\n' +
    '          if (filmRow.firstChild && (!document.activeElement || document.activeElement === document.body || boxActions.contains(document.activeElement))) { filmRow.firstChild.focus({ preventScroll: true }); main.scrollTop = top; }\n' +
    '        })\n' +
    '        .catch(function () {});\n' +
    '    } else if (item.IsFolder || item.Type === "BoxSet") {\n      button(\n        "Browse " + item.Name,',
  "collection films on its page",
);
// Posters load ahead: the observer measured against the window, but pages scroll inside <main>,
// which clips everything below, so posters only loaded once visible.
await patch(
  "app.js",
  '        { root: null, rootMargin: "160px 240px" },',
  '        { root: document.getElementById("main"), rootMargin: "1400px 600px" },',
  "posters load ahead in libraries",
);
await patch(
  "app.js",
  "      card.nextElementSibling && card.nextElementSibling.nextElementSibling,\n    ].forEach(function (node) {\n      if (node) loadPoster(node.querySelector(\"img[data-src]\"));\n    });",
  "      card.nextElementSibling && card.nextElementSibling.nextElementSibling,\n    ].forEach(function (node) {\n      if (node) loadPoster(node.querySelector(\"img[data-src]\"));\n    });\n" +
    "    // The next rows of a library grid too.\n" +
    "    if (card.parentNode && card.parentNode.classList.contains(\"grid\"))\n" +
    "      for (var ahead = card.nextElementSibling, n = 0; ahead && n < 24; ahead = ahead.nextElementSibling, n++)\n" +
    "        loadPoster(ahead.querySelector(\"img[data-src]\"));",
  "next grid rows load ahead",
);
// LG: Jellyfin's DefaultAudioStreamIndex follows the user's language, but LG's player plays the
// track flagged default in the file. A wanted track that isn't the file's default needs a remux.
await patch(
  "app.js",
  "      var audioNeedsRemux = !nativeTrackControl && options.audioIndex != null &&\n        (!sourceMetadata || options.audioIndex !== sourceMetadata.DefaultAudioStreamIndex);",
  "      var fileAudioStreams = ((sourceMetadata && sourceMetadata.MediaStreams) || []).filter(function (s) { return s.Type === \"Audio\"; }),\n" +
    "        fileAudio = fileAudioStreams.find(function (s) { return s.IsDefault; }) || fileAudioStreams[0],\n" +
    "        wantedAudio = options.audioIndex != null ? options.audioIndex : sourceMetadata && sourceMetadata.DefaultAudioStreamIndex;\n" +
    "      var audioNeedsRemux = !nativeTrackControl && wantedAudio != null &&\n" +
    "        (fileAudio ? wantedAudio !== fileAudio.Index : !sourceMetadata || wantedAudio !== sourceMetadata.DefaultAudioStreamIndex);",
  "LG plays the chosen audio track",
);
await patch(
  "app.js",
  "        AudioStreamIndex: options.audioIndex,\n        SubtitleStreamIndex: subtitleCues ? -1 : options.subtitleIndex,",
  "        AudioStreamIndex: options.audioIndex != null ? options.audioIndex : audioNeedsRemux ? wantedAudio : undefined,\n        SubtitleStreamIndex: subtitleCues ? -1 : options.subtitleIndex,",
  "LG plays the chosen audio track (request)",
);
// Setting «Preferred audio language»: the language played by default, before the remembered last
// choice and the Jellyfin profile. Stored with the anime language and synced the same way.
await patch(
  "app.js",
  '    row(playback, "Anime audio language", function () {',
  '    var audioNames = {deu: "German", eng: "English", fra: "French", ita: "Italian", spa: "Spanish", jpn: "Japanese", kor: "Korean", zho: "Chinese"};\n' +
    '    row(playback, "Preferred audio language", function () {\n' +
    '      return audioNames[readPreference("audio-defaults", {}).language] || "Use profile setting";\n' +
    '    }, "Played first when a title has it. Syncs across Ember devices for this profile.", function (control) {\n' +
    '      var choices = [["", "Use profile setting"]].concat(Object.keys(audioNames).map(function (code) { return [code, audioNames[code]]; }));\n' +
    '      settingChoices("Preferred audio language", choices, readPreference("audio-defaults", {}).language || "", function (value) {\n' +
    '        saveLanguagePreference("audio-defaults", Object.assign({}, readPreference("audio-defaults", {}), {language: value}));\n' +
    '        control.refreshSetting();\n' +
    '      }, control);\n' +
    '    }, function () {\n' +
    '      return "Preferred audio language: " + (audioNames[readPreference("audio-defaults", {}).language] || "Use profile setting");\n' +
    '    });\n' +
    '    row(playback, "Anime audio language", function () {',
  "preferred audio language setting",
);
await patch(
  "app.js",
  '        saveLanguagePreference("audio-defaults", {animeLanguage: value});',
  '        saveLanguagePreference("audio-defaults", Object.assign({}, readPreference("audio-defaults", {}), {animeLanguage: value}));',
  "anime language keeps the preferred language",
);
await patch(
  "app.js",
  '              ["", "jpn", "eng", "spa", "fra", "deu", "kor", "zho"].indexOf(remote.animeLanguage) >= 0)\n            remote = {animeLanguage: remote.animeLanguage};',
  '              ["", "jpn", "eng", "spa", "fra", "deu", "kor", "zho"].indexOf(remote.animeLanguage || "") >= 0 &&\n' +
    '              ["", "deu", "eng", "fra", "ita", "spa", "jpn", "kor", "zho"].indexOf(remote.language || "") >= 0)\n' +
    '            remote = {animeLanguage: remote.animeLanguage || "", language: remote.language || ""};',
  "preferred audio language syncs",
);
await patch(
  "app.js",
  '      chosen = C.preferredTrack(source || {}, "Audio", scoped);\n    if (chosen != null) return chosen;',
  '      chosen = C.preferredTrack(source || {}, "Audio", scoped);\n    if (chosen != null) return chosen;\n' +
    '    var wantedLanguage = readPreference("audio-defaults", {}).language;\n' +
    '    if (wantedLanguage) {\n' +
    '      var alias = {deu: "ger", fra: "fre", zho: "chi"}[wantedLanguage],\n' +
    '        inLanguage = ((source && source.MediaStreams) || []).filter(function (s) {\n' +
    '          var l = String(s.Language || "").toLowerCase();\n' +
    '          return s.Type === "Audio" && (l === wantedLanguage || l === alias);\n' +
    '        });\n' +
    '      var pick = inLanguage.find(function (s) { return s.IsDefault; }) || inLanguage[0];\n' +
    '      if (pick) return pick.Index;\n' +
    '    }',
  "preferred audio language is played",
);
await patch(
  "app.js",
  '          subtitleDefaults().mode !== "remember" || subtitleDefaults().foreignEnglish || readPreference("audio-defaults", {}).animeLanguage ||',
  '          subtitleDefaults().mode !== "remember" || subtitleDefaults().foreignEnglish || readPreference("audio-defaults", {}).animeLanguage || readPreference("audio-defaults", {}).language ||',
  "preferred audio language needs the track list",
);
// Fire TV: a file the device player cannot read (e.g. an MKV whose tracks use zlib compression,
// "ContentCompAlgo 0 not supported" in Media3) first gets a server remux with unchanged video and
// audio. Only when that fails too does playback fall back to Compatibility (H.264 / AAC stereo).
// Later track changes of the same video keep the remux instead of trying direct play again.
await patch(
  "app.js",
  "      if (options.compatibility == null) options.compatibility = previous.compatibility;",
  "      if (options.compatibility == null) options.compatibility = previous.compatibility;\n" +
    "      if (options.noDirectPlay == null) options.noDirectPlay = previous.noDirectPlay;",
  "Track change keeps the server remux",
);
await patch(
  "app.js",
  "      var skipDirectPlay = !!policy.audioRemux || audioOnly || !!live || !!options.compatibility ||",
  "      var skipDirectPlay = !!policy.audioRemux || audioOnly || !!live || !!options.compatibility || !!options.noDirectPlay ||",
  "Remux instead of direct play",
);
await patch(
  "app.js",
  "        compatibility: !!options.compatibility,\n        maxBitrate: maxBitrate,",
  "        compatibility: !!options.compatibility,\n        noDirectPlay: !!options.noDirectPlay,\n        maxBitrate: maxBitrate,",
  "Remember the server remux",
);
await patch(
  "app.js",
  '        policyReason: policy.mpv && selected.method !== "DirectPlay" ? "Server conversion uses Media3" : policy.reason,',
  '        policyReason: options.noDirectPlay && options.policyReason ? options.policyReason : policy.mpv && selected.method !== "DirectPlay" ? "Server conversion uses Media3" : policy.reason,',
  "Reason of the server remux",
);
await patch(
  "app.js",
  "    try {\n      await play(active.item, ticks, false, false, {\n        compatibility: true,\n" +
    "        metrics: automatic ? active.metrics : null,\n" +
    "        learnDecoder: automatic && active.decoderRejected && active.decoderKey,",
  '    var remuxFirst = automatic && P.id === "firetv" && active.nativeMode && active.method === "DirectPlay" && !active.noDirectPlay;\n' +
    "    try {\n      await play(active.item, ticks, false, false, {\n        compatibility: !remuxFirst,\n" +
    "        noDirectPlay: remuxFirst || undefined,\n" +
    "        metrics: automatic ? active.metrics : null,\n" +
    "        learnDecoder: !remuxFirst && automatic && active.decoderRejected && active.decoderKey,",
  "Failed direct play: server remux first",
);
await patch(
  "app.js",
  '          ? active.fallbackReason + "; retried with Compatibility"',
  '          ? active.fallbackReason + (remuxFirst ? "; retried with server remux" : "; retried with Compatibility")',
  "Reason text of the retry",
);

// Sorting as in Plex: the list names each field once (Title, Release date, Date added); the
// chosen one carries an arrow (down = ascending, up = descending) and choosing it again turns
// the direction round. The toolbar button shows the field with its arrow (fork/style.css).
await patch(
  "app.js",
  '        ["episode-desc", "Episode number (last to first)"],\n      );\n',
  '        ["episode-desc", "Episode number (last to first)"],\n      );\n' +
    '    var forkSortFields = { title: ["Title", "asc"], release: ["Release date", "desc"], added: ["Date added", "desc"], episode: ["Episode number", "asc"] };\n' +
    '    function forkSortNow() {\n' +
    '      return String(state.options.sort || sortOptions[0][0]).split("-");\n' +
    '    }\n' +
    '    function forkSortChoices() {\n' +
    '      var now = forkSortNow(), seen = {};\n' +
    '      return sortOptions.filter(function (entry) {\n' +
    '        var field = entry[0].split("-")[0];\n' +
    '        if (seen[field]) return false;\n' +
    '        return (seen[field] = true);\n' +
    '      }).map(function (entry) {\n' +
    '        var field = entry[0].split("-")[0], info = forkSortFields[field] || [entry[1], "asc"];\n' +
    '        if (field === now[0]) return [field + "-" + (now[1] === "asc" ? "desc" : "asc"), info[0], now[1]];\n' +
    '        return [field + "-" + info[1], info[0]];\n' +
    '      });\n' +
    '    }\n',
  "Sort fields with direction",
);
await patch(
  "app.js",
  '      dialog.setAttribute("aria-label", title);\n',
  '      dialog.setAttribute("aria-label", title);\n      dialog.dataset.forkKind = kind;\n',
  "Width of the options panel follows its content (fork/style.css)",
);
await patch(
  "app.js",
  '    button(\n      "Refresh library",\n      function () {\n        return change(Object.assign({}, state.options), "sort");\n      },\n      toolbar,\n    );\n',
  '    button(\n      "Refresh library",\n      function () {\n        return change(Object.assign({}, state.options), "sort");\n      },\n      toolbar,\n    ).classList.add("fork-refresh");\n',
  "Refresh as a symbol (fork/style.css)",
);
await patch(
  "app.js",
  '      if (kind === "sort") choices = sortOptions;',
  '      if (kind === "sort") choices = forkSortChoices();',
  "Sort dialog lists each field once",
);
await patch(
  "app.js",
  '        option.setAttribute(\n          "aria-pressed",\n          String(state.options[kind] === choice[0]),\n        );\n',
  '        option.setAttribute(\n          "aria-pressed",\n          String(state.options[kind] === choice[0] || !!choice[2]),\n        );\n' +
    '        if (choice[2]) option.dataset.forkDir = choice[2];\n',
  "Arrow on the chosen sort field",
);
await patch(
  "app.js",
  '          ? (sortOptions.find(function (entry) {\n              return entry[0] === state.options.sort;\n            }) || sortOptions[0])[1]\n',
  '          ? (forkSortFields[forkSortNow()[0]] || [sortOptions[0][1]])[0]\n',
  "Sort button names the field only",
);
await patch(
  "app.js",
  '      ).id = "library-" + kind;\n    });\n',
  '      ).id = "library-" + kind;\n' +
    '      if (kind === "sort") toolbar.lastElementChild.dataset.forkDir = forkSortNow()[1];\n' +
    '      if (kind === "watched") toolbar.lastElementChild.dataset.forkShow = state.options.watched || "all";\n' +
    '    });\n',
  "Arrow on the sort button",
);

// Scrolling as in Plex (fork/scroll.js): on Home and in a library the focus no longer jumps the
// page by the browser's "nearest" rule; the chosen card glides to a fixed place instead.
await patch(
  "app.js",
  "    node.focus();\n    if (nav.contains(node)) {",
  "    var forkScroll = window.WholphinScroll && window.WholphinScroll.handles(node);\n" +
    "    node.focus(forkScroll ? { preventScroll: true } : undefined);\n    if (nav.contains(node)) {",
  "focus without the browser's scrolling where the fork scrolls",
);
await patch(
  "app.js",
  '    } else node.scrollIntoView({ block: "nearest", inline: "nearest" });',
  '    } else if (forkScroll) window.WholphinScroll.run(node);\n    else node.scrollIntoView({ block: "nearest", inline: "nearest" });',
  "fork scrolling instead of scrollIntoView",
);
await patch(
  "app.js",
  "    if (rows && rows.contains(node)) {\n      var section = node.closest(\"section\");",
  "    if (rows && rows.contains(node) && !forkScroll) {\n      var section = node.closest(\"section\");",
  "Home rows glide in fork/scroll.js",
);
// Subtitle defaults of the fork: off unless chosen (the original remembers the last choice and
// picks English subtitles for every non-English audio track, i.e. also for German audio).
// "Preferred language" is German when switched on in Settings.
await patch(
  "app.js",
  '{mode: "remember", language: "eng", foreignEnglish: true}',
  '{mode: "off", language: "deu", foreignEnglish: false}',
  "Subtitle defaults",
);

// Native playback by default and direct play with a track choice come from the original since 0.2.93.
// Watched check marks and episodes opening in the season view come from the original since 0.2.82.

// A playlist or a collection opens its items directly instead of its detail page.
await patch(
  "app.js",
  "return detail(item.Id, !!item.IsLiveProgram);",
  "return item.Type === \"Playlist\" ? forkPlaylist(item) : item.Type === \"BoxSet\" ? forkCollection(item) : detail(item.Id, !!item.IsLiveProgram);",
  "Playlist and collection open their items",
);
// A playlist opens its items directly (no detail page and "Browse" step), loaded at once,
// in playlist order: watchlists synced from Plex list the newest first.
// Episodes are shown as their series, once: such watchlists list every single episode.
// The playlist "Watchlist" and the playlists library are called "Merkliste", as in Plex, and
// the library opens its only playlist directly.
// Fire TV and Google TV: switch for the app's own DTS/TrueHD decoder (fork/firetv.mjs).
await patch(
  "app.js",
  '    if (P.hdrOptions) row(device, "HDR formats"',
  '    if (P.hdrOptions && (P.playbackDiagnostics().softwareAudio || []).length) row(device, "DTS and TrueHD audio", function () {\n' +
    '      return localStorage.getItem("wholphin-fork-audio-decoder") === "off" ? "Convert to Dolby Digital (server)" : "Decode in the app";\n' +
    '    }, "Decoding in the app plays the original file with all subtitles. Choose conversion if a soundbar or receiver should get surround sound as Dolby Digital. Applies to the next video.", function (control) {\n' +
    '      settingChoices("DTS and TrueHD audio", [["on", "Decode in the app"], ["off", "Convert to Dolby Digital (server)"]], localStorage.getItem("wholphin-fork-audio-decoder") === "off" ? "off" : "on", function (value) {\n' +
    '        if (value === "off") localStorage.setItem("wholphin-fork-audio-decoder", "off");\n' +
    '        else localStorage.removeItem("wholphin-fork-audio-decoder");\n' +
    '        control.refreshSetting();\n' +
    '      }, control);\n' +
    '    });\n' +
    '    if (P.hdrOptions) row(device, "HDR formats"',
  "DTS decoder setting",
);
await patch(
  "app.js",
  "  async function seasonsPage(seriesId) {",
  "  function forkWatchlistName(name) {\n" +
    "    var german = !window.wholphinI18n || window.wholphinI18n.lang !== \"en\";\n" +
    "    return name === \"Watchlist\" || name === \"Playlists\" ? (german ? \"Merkliste\" : \"Watchlist\") : name;\n" +
    "  }\n" +
    "  async function forkPlaylists(library) {\n" +
    "    var found = await api(\"/Users/\" + session.user + \"/Items\", { ParentId: library.Id, Limit: 2 });\n" +
    "    var only = (found.Items || []).length === 1 && found.Items[0].Type === \"Playlist\" ? found.Items[0] : null;\n" +
    "    return only ? forkPlaylist(only) : listing(library.Id, forkWatchlistName(library.Name));\n" +
    "  }\n" +
    "  async function forkPlaylist(item) {\n" +
    "    var r = reset(forkWatchlistName(item.Name));\n" +
    "    main.className = \"library-page fork-playlist-page\";\n" +
    "    var info = el(\"p\", \"Loading…\", main);\n" +
    "    info.className = \"metadata\";\n" +
    "    var data = await api(\"/Playlists/\" + encodeURIComponent(item.Id) + \"/Items\", {\n" +
    "      UserId: session.user,\n" +
    "      Fields: \"PrimaryImageAspectRatio,ProductionYear\",\n" +
    "    });\n" +
    "    if (r !== revision) return;\n" +
    "    var entries = [], seriesIds = [], seen = {};\n" +
    "    (data.Items || []).forEach(function (entry) {\n" +
    "      if (entry.Type === \"Episode\" && entry.SeriesId) {\n" +
    "        if (seen[entry.SeriesId]) return;\n" +
    "        seen[entry.SeriesId] = true;\n" +
    "        seriesIds.push(entry.SeriesId);\n" +
    "        entries.push({ seriesId: entry.SeriesId, episode: entry });\n" +
    "      } else entries.push(entry);\n" +
    "    });\n" +
    "    var series = {};\n" +
    "    if (seriesIds.length) {\n" +
    "      var found = await api(\"/Users/\" + session.user + \"/Items\", {\n" +
    "        Ids: seriesIds.join(\",\"),\n" +
    "        Fields: \"PrimaryImageAspectRatio,ProductionYear\",\n" +
    "      });\n" +
    "      if (r !== revision) return;\n" +
    "      (found.Items || []).forEach(function (s) { series[s.Id] = s; });\n" +
    "    }\n" +
    "    var items = entries.map(function (entry) {\n" +
    "      return entry.seriesId ? series[entry.seriesId] || entry.episode : entry;\n" +
    "    });\n" +
    "    info.textContent = items.length + \" items loaded\";\n" +
    "    if (!items.length) el(\"p\", \"No items found.\", main);\n" +
    "    else {\n" +
    "      var grid = cards(items, main);\n" +
    "      var restoreFrame = stack[stack.length - 1];\n" +
    "      var restore = Array.prototype.find.call(grid.children, function (card) {\n" +
    "        return restoreFrame && card.dataset.item === restoreFrame.focus;\n" +
    "      });\n" +
    "      (restore || grid.firstElementChild).focus();\n" +
    "    }\n" +
    // Plex watchlist titles that are not in the library yet (fork/plex.js).
    "    if (window.WholphinPlexMissing) window.WholphinPlexMissing({\n" +
    "      parent: main,\n" +
    "      valid: function () { return r === revision; },\n" +
    "      cards: function (list, parent, onSelect) { return cards(list, parent, null, null, onSelect); },\n" +
    "    });\n" +
    "  }\n" +
    // Pages of the fork outside the library (TMDB information page), with Back like any page.
    "  window.WholphinPage = function (title, build) {\n" +
    "    run(function () {\n" +
    "      return go(function () {\n" +
    "        var pageRevision = reset(title);\n" +
    "        main.className = \"detail-page fork-collection-page fork-tmdb-page\";\n" +
    "        return build(main, function () { return pageRevision === revision; });\n" +
    "      });\n" +
    "    });\n" +
    "  };\n" +
    "  async function seasonsPage(seriesId) {",
  "Playlist page",
);
await patch(
  "app.js",
  '        label = name === "tv" ? "TV" : name === "kids tv" ? "Kids TV" : item.Name;',
  '        label = name === "tv" ? "TV" : name === "kids tv" ? "Kids TV" : item.CollectionType === "playlists" ? forkWatchlistName(item.Name) : item.Name;',
  "Playlists library called Merkliste",
);
await patch(
  "app.js",
  "              : listing(item.Id, item.Name);",
  "              : item.CollectionType === \"playlists\" ? forkPlaylists(item) : listing(item.Id, item.Name);",
  "Playlists library opens its only playlist",
);

// Series page as in Plex: series poster beside the title, season posters instead of the series
// poster, no "Continue watching" row (it stays hidden for the Play button, see style.css).
await patch(
  "app.js",
  "    else if (!landscape && item.SeriesId) id = item.SeriesId;",
  "    else if (!landscape && item.SeriesId && !(item.Type === \"Season\" && tags.Primary)) id = item.SeriesId;",
  "Season posters",
);
await patch(
  "app.js",
  '      "detail-page" + (item.Type === "Series" ? " series-detail" : item.Type === "Movie" ? " movie-detail" : "");',
  '      "detail-page" + (item.Type === "Series" ? " series-detail" : item.Type === "Movie" ? " movie-detail" : "");\n' +
    '    if (item.Type === "Series" && item.ImageTags && item.ImageTags.Primary) {\n' +
    '      var forkPoster = el("img", null, null);\n' +
    '      main.insertBefore(forkPoster, main.firstChild);\n' +
    '      forkPoster.className = "fork-series-poster";\n' +
    '      forkPoster.alt = "";\n' +
    '      main.classList.add("fork-has-poster");\n' +
    '      setImageSource(forkPoster, session.server + "/Items/" + encodeURIComponent(item.Id) + "/Images/Primary?maxWidth=450&quality=85");\n' +
    "    }",
  "Series poster",
);
// Remote on the series page: down from Play leads to the seasons (the original jumps to the cast),
// up from the seasons back to Play (the hidden "Continue watching" row cannot take the focus).
await patch(
  "app.js",
  '    if ((!playing || livePreview) && key === 40 && active.closest(".actions")) {',
  '    if ((!playing || livePreview) && key === 40 && active.closest(".actions") && main.querySelector(".season-grid .card")) {\n' +
    '      focusContent(main.querySelector(".season-grid .card"));\n' +
    "      return;\n" +
    "    }\n" +
    '    if ((!playing || livePreview) && key === 40 && active.closest(".actions")) {',
  "Series page: Play down to the seasons",
);
await patch(
  "app.js",
  '            main.querySelector(".series-continue .card") ||',
  '            (main.classList.contains("series-detail") ? null : main.querySelector(".series-continue .card")) ||',
  "Series page: seasons up to Play",
);
// The series page opens with Play focused, as in Plex (the original focuses the hidden row).
await patch(
  "app.js",
  "          seriesPlay.disabled = false;",
  "          seriesPlay.disabled = false;\n" +
    '          if (document.activeElement === main.querySelector(".season-grid .card") &&\n' +
    "              !(stack[stack.length - 1] && stack[stack.length - 1].focus)) {\n" +
    "            seriesPlay.focus();\n" +
    "            main.scrollTop = 0;\n" +
    "          }",
  "Series page: Play focused",
);
// A collection opens a page as in Plex: collection poster, years and description, a Play
// button (first movie not yet watched) and the movies below, with title and year.
await patch(
  "app.js",
  "  async function seasonsPage(seriesId) {",
  // Collection names without "Filmreihe"/"Collection": "Alien" instead of "Alien Filmreihe".
  "  function forkShortName(name) {\n" +
    "    return String(name || \"\").replace(/[\\s-]+(Filmreihe|Collection)(?=$|:)/i, \"\") || name;\n" +
    "  }\n" +
    "  async function forkCollection(item) {\n" +
    "    var r = reset(forkShortName(item.Name));\n" +
    "    var data = await Promise.all([\n" +
    "      api(\"/Users/\" + session.user + \"/Items/\" + item.Id),\n" +
    "      api(\"/Users/\" + session.user + \"/Items\", {\n" +
    "        ParentId: item.Id,\n" +
    "        SortBy: \"ProductionYear,PremiereDate,SortName\",\n" +
    "        Fields: \"PrimaryImageAspectRatio,ProductionYear,PremiereDate,SortName,UserData\",\n" +
    "      }),\n" +
    "    ]);\n" +
    "    if (r !== revision) return;\n" +
    "    var full = data[0], movies = data[1].Items || [];\n" +
    // The server keeps a collection's own order and ignores SortBy, so sort by release here.
    "    function forkReleased(m) { return m.PremiereDate || (m.ProductionYear ? m.ProductionYear + \"-12-31\" : \"9999\"); }\n" +
    "    movies.sort(function (a, b) { var x = forkReleased(a), y = forkReleased(b); return x < y ? -1 : x > y ? 1 : String(a.SortName || a.Name).localeCompare(String(b.SortName || b.Name)); });\n" +
    "    main.className = \"detail-page fork-collection-page\";\n" +
    "    setBackdrop(full);\n" +
    "    if (full.ImageTags && full.ImageTags.Primary) {\n" +
    "      var poster = el(\"img\", null, null);\n" +
    "      poster.className = \"fork-series-poster\";\n" +
    "      poster.alt = \"\";\n" +
    "      main.insertBefore(poster, main.firstChild);\n" +
    "      main.classList.add(\"fork-has-poster\");\n" +
    "      setImageSource(poster, session.server + \"/Items/\" + encodeURIComponent(full.Id) + \"/Images/Primary?maxWidth=450&quality=85\");\n" +
    "    }\n" +
    "    var years = movies.map(function (m) { return m.ProductionYear; }).filter(Boolean),\n" +
    "      first = Math.min.apply(null, years), last = Math.max.apply(null, years),\n" +
    "      facts = [];\n" +
    "    if (full.OfficialRating) facts.push(full.OfficialRating);\n" +
    "    if (years.length) facts.push(first === last ? String(first) : first + \" — \" + last);\n" +
    "    if (facts.length) el(\"p\", facts.join(\" · \"), main).className = \"metadata\";\n" +
    "    if (full.Overview) el(\"p\", full.Overview, main).className = \"overview\";\n" +
    "    var actions = el(\"div\", null, main);\n" +
    "    actions.className = \"actions\";\n" +
    "    var next = movies.find(function (m) { return !(m.UserData && m.UserData.Played); }) || movies[0];\n" +
    "    var playButton = next && button(\"Play\", function () {\n" +
    "      return play(next, (next.UserData && next.UserData.PlaybackPositionTicks) || 0, true);\n" +
    "    }, actions);\n" +
    "    var section = el(\"section\", null, main);\n" +
    "    section.className = \"fork-collection-movies\";\n" +
    "    el(\"h2\", movies.length === 1 ? \"1 movie\" : movies.length + \" movies\", section);\n" +
    "    if (!movies.length) return;\n" +
    "    var grid = cards(movies, section);\n" +
    "    grid.classList.add(\"season-grid\", \"rail\", \"portrait\");\n" +
    "    var restoreFrame = stack[stack.length - 1];\n" +
    "    var restore = Array.prototype.find.call(grid.children, function (card) {\n" +
    "      return restoreFrame && card.dataset.item === restoreFrame.focus;\n" +
    "    });\n" +
    "    focusContent(restore || playButton || grid.firstElementChild);\n" +
    "    main.scrollTop = 0;\n" +
    "  }\n" +
    "  async function seasonsPage(seriesId) {",
  "Collection page",
);
// Cast: OK on a person opens a page as in Plex with picture, name, biography and the movies and
// shows of the library with this person (the original does nothing).
await patch(
  "app.js",
  "          figure.tabIndex = 0;",
  "          figure.tabIndex = 0;\n" +
    "          (function (target, who) {\n" +
    "            target.onclick = function () {\n" +
    "              run(function () { return go(function () { return forkPerson(who); }); });\n" +
    "            };\n" +
    "            target.addEventListener(\"keydown\", function (event) {\n" +
    "              if (event.keyCode !== 13) return;\n" +
    "              event.preventDefault();\n" +
    "              event.stopPropagation();\n" +
    "              target.onclick();\n" +
    "            });\n" +
    "          })(figure, person);\n" +
    // Marks the person so "Back" from the person page returns to this very figure.
    "          figure.dataset.item = \"cast:\" + (person.Id || person.Name);",
  "Cast opens the person",
);
// Back from a person page: the figure of that person gets the focus again. The page's own
// focus (Play, first season) comes later after loading, so it is set again a few times until
// the remote is used.
await patch(
  "app.js",
  "      row.loadMoreCast();",
  "      row.loadMoreCast();\n" +
    "      (function (frame) {\n" +
    "        var key = frame && frame.focus;\n" +
    "        if (!key || key.indexOf(\"cast:\") !== 0) return;\n" +
    "        function find() { return Array.prototype.find.call(row.children, function (f) { return f.dataset.item === key; }); }\n" +
    "        while (!find() && renderedCast < people.length) row.loadMoreCast();\n" +
    "        var target = find(), moved = false;\n" +
    "        if (!target) return;\n" +
    "        function stop() { moved = true; window.removeEventListener(\"keydown\", stop, true); }\n" +
    "        window.addEventListener(\"keydown\", stop, true);\n" +
    "        [0, 300, 800, 1500, 2500].forEach(function (ms) {\n" +
    "          setTimeout(function () {\n" +
    "            if (moved || !target.isConnected || document.activeElement === target) return;\n" +
    "            focusContent(target);\n" +
    "          }, ms);\n" +
    "        });\n" +
    "        setTimeout(stop, 3000);\n" +
    "      })(stack[stack.length - 1]);",
  "Back from a person focuses that person",
);
// "Continue watching" on the home page: titles removed by hand or not watched for the chosen
// number of days drop out (fork/continue.js).
await patch(
  "app.js",
  "        EnableResumable: row.parent ? false : undefined,",
  "        EnableResumable: row.parent ? false : undefined,\n" +
    "        NextUpDateCutoff: window.WholphinContinue ? window.WholphinContinue.cutoff() : undefined,",
  "Continue watching: next up date limit",
);
await patch(
  "app.js",
  "    if (row.kind === \"resume\") return C.combineResume(await resume(), []);",
  "    function forkContinue(items) { return window.WholphinContinue ? window.WholphinContinue.filter(items) : items; }\n" +
    "    if (row.kind === \"resume\") return C.combineResume(forkContinue(await resume()), []);",
  "Continue watching: resume filter",
);
await patch(
  "app.js",
  "    if (row.kind === \"next\") return next();",
  "    if (row.kind === \"next\") return forkContinue(await next());",
  "Continue watching: next up filter",
);
await patch(
  "app.js",
  "      var both = await Promise.all([resume(), next()]);",
  "      var both = (await Promise.all([resume(), next()])).map(forkContinue);",
  "Continue watching: combined filter",
);
// Movie and series page: "Trailer" opens the trailer in the TV's YouTube app (fork/trailer.js).
await patch(
  "app.js",
  "    function updateFavorite() {",
  "    if (window.WholphinTrailer) window.WholphinTrailer.item(actions, item, favorite);\n" +
    "    function updateFavorite() {",
  "Trailer button",
);
await patch(
  "app.js",
  "  async function seasonsPage(seriesId) {",
  "  async function forkPerson(person) {\n" +
    "    var r = reset(person.Name);\n" +
    "    var data = await Promise.all([\n" +
    "      api(\"/Users/\" + session.user + \"/Items/\" + person.Id).catch(function () { return {}; }),\n" +
    "      api(\"/Users/\" + session.user + \"/Items\", {\n" +
    "        PersonIds: person.Id,\n" +
    "        Recursive: true,\n" +
    "        IncludeItemTypes: \"Movie,Series\",\n" +
    "        SortBy: \"ProductionYear,SortName\",\n" +
    "        SortOrder: \"Descending\",\n" +
    "        Fields: \"PrimaryImageAspectRatio,ProductionYear,PremiereDate,SortName,UserData\",\n" +
    "      }),\n" +
    "    ]);\n" +
    "    if (r !== revision) return;\n" +
    "    var full = data[0] || {}, titles = data[1].Items || [];\n" +
    "    main.className = \"detail-page fork-collection-page fork-person-page\";\n" +
    "    if (person.PrimaryImageTag || (full.ImageTags && full.ImageTags.Primary)) {\n" +
    "      var picture = el(\"img\", null, null);\n" +
    "      picture.className = \"fork-series-poster\";\n" +
    "      picture.alt = \"\";\n" +
    "      main.insertBefore(picture, main.firstChild);\n" +
    "      main.classList.add(\"fork-has-poster\");\n" +
    "      setImageSource(picture, session.server + \"/Items/\" + encodeURIComponent(person.Id) + \"/Images/Primary?maxWidth=450&quality=85\");\n" +
    "    }\n" +
    // Birth and death date as in Plex: label column, date, age in brackets (today's age while
    // alive, the age at death otherwise). Jellyfin keeps the death date in EndDate.
    // The server stores midnight of its own time zone (17 June 23:00 UTC for 18 June), so the
    // nearest UTC day is the right one, whatever the time zone of the TV.
    "    var forkDay = function (value) { return new Date(new Date(value).getTime() + 43200000); };\n" +
    "    if (full.PremiereDate) {\n" +
    "      var english = window.wholphinI18n && window.wholphinI18n.lang === \"en\",\n" +
    "        born = forkDay(full.PremiereDate), died = full.EndDate ? forkDay(full.EndDate) : null,\n" +
    "        now = new Date(), forkToday = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())),\n" +
    "        dates = el(\"div\", null, main);\n" +
    "      dates.className = \"fork-person-dates\";\n" +
    "      var forkAge = function (until) {\n" +
    "        var years = until.getUTCFullYear() - born.getUTCFullYear();\n" +
    "        if (until.getUTCMonth() < born.getUTCMonth() || (until.getUTCMonth() === born.getUTCMonth() && until.getUTCDate() < born.getUTCDate())) years--;\n" +
    "        return years >= 0 && years < 130 ? \" (\" + years + (english ? (years === 1 ? \" year\" : \" years\") : (years === 1 ? \" Jahr\" : \" Jahre\")) + \")\" : \"\";\n" +
    "      };\n" +
    "      var forkDateRow = function (label, date, extra) {\n" +
    "        var row = el(\"p\", null, dates);\n" +
    "        el(\"span\", label, row).className = \"fork-person-date-label\";\n" +
    "        el(\"span\", date.toLocaleDateString(english ? \"en-GB\" : \"de-CH\", { day: \"numeric\", month: \"long\", year: \"numeric\", timeZone: \"UTC\" }) + extra, row).className = \"fork-person-date-value\";\n" +
    "      };\n" +
    "      forkDateRow(english ? \"Born\" : \"Geboren\", born, (died ? \"\" : forkAge(forkToday)) +\n" +
    "        (full.ProductionLocations && full.ProductionLocations[0] ? \" · \" + full.ProductionLocations[0] : \"\"));\n" +
    "      if (died) forkDateRow(english ? \"Died\" : \"Gestorben\", died, forkAge(died));\n" +
    "    }\n" +
    "    if (full.Overview) el(\"p\", full.Overview, main).className = \"overview\";\n" +
    "    var section = el(\"section\", null, main);\n" +
    "    section.className = \"fork-collection-movies\";\n" +
    // No biography in Jellyfin: German Wikipedia or the English text (fork/biography.js).
    "    if (!full.Overview && full.Id && window.WholphinBiography) window.WholphinBiography(full).then(function (text) {\n" +
    "      if (!text || r !== revision) return;\n" +
    "      var late = document.createElement(\"p\");\n" +
    "      late.className = \"overview fork-bio-late\";\n" +
    "      late.setAttribute(\"data-no-i18n\", \"\");\n" +
    "      late.textContent = text;\n" +
    "      main.insertBefore(late, section);\n" +
    "    });\n" +
    "    var libraryHeading = el(\"h2\", \"In your library (\" + titles.length + \")\", section);\n" +
    "    var grid = null, restoreFrame = stack[stack.length - 1], restore = null;\n" +
    "    var empty = titles.length ? null : el(\"p\", \"No items found.\", section);\n" +
    "    if (titles.length) {\n" +
    "      grid = cards(titles, section);\n" +
    "      grid.classList.add(\"season-grid\", \"rail\", \"portrait\");\n" +
    "      restore = Array.prototype.find.call(grid.children, function (card) {\n" +
    "        return restoreFrame && card.dataset.item === restoreFrame.focus;\n" +
    "      });\n" +
    "    }\n" +
    // The biography is shortened before anything is focused: with the whole text on the page the
    // first title lay far below, and the page scrolled down to it (fork/overview.js).
    "    var more = window.WholphinOverview && window.WholphinOverview();\n" +
    "    if (restore || more || grid) focusContent(restore || more || grid.firstElementChild);\n" +
    "    main.scrollTop = 0;\n" +
    // Full filmography from TMDB below the library titles (fork/filmography.js).
    "    if (window.WholphinFilmography) window.WholphinFilmography({\n" +
    "      person: full,\n" +
    "      after: section,\n" +
    "      grid: grid,\n" +
    "      restore: !restore && restoreFrame && restoreFrame.focus,\n" +
    "      valid: function () { return r === revision; },\n" +
    // The server keeps only the first 15 actors of a title; the filmography knows the others.
    "      add: function (ids) {\n" +
    "        return api(\"/Users/\" + session.user + \"/Items\", {\n" +
    "          Ids: ids.join(\",\"),\n" +
    "          Fields: \"PrimaryImageAspectRatio,ProductionYear,PremiereDate,SortName,UserData\",\n" +
    "        }).then(function (found) {\n" +
    "          var extra = found.Items || [];\n" +
    "          if (r !== revision || !extra.length) return grid;\n" +
    "          if (empty) empty.remove();\n" +
    "          var known = grid ? grid.children.length : 0;\n" +
    "          grid = cards(extra, section, null, grid);\n" +
    "          grid.classList.add(\"season-grid\", \"rail\", \"portrait\");\n" +
    "          Array.prototype.slice.call(grid.children, known).forEach(function (card) {\n" +
    "            var year = card.item.ProductionYear || 0;\n" +
    "            var before = Array.prototype.find.call(grid.children, function (other) {\n" +
    "              return other !== card && (other.item.ProductionYear || 0) < year;\n" +
    "            });\n" +
    "            if (before) grid.insertBefore(card, before);\n" +
    "            if (!restore && restoreFrame && card.dataset.item === restoreFrame.focus) restore = card;\n" +
    "          });\n" +
    "          libraryHeading.textContent = \"In your library (\" + grid.children.length + \")\";\n" +
    "          if (restore && extra.indexOf(restore.item) >= 0) focusContent(restore);\n" +
    "          return grid;\n" +
    "        });\n" +
    "      },\n" +
    "      open: function (id) {\n" +
    "        run(function () { return go(function () { return detail(id); }); });\n" +
    "      },\n" +
    "      page: function (title, build) {\n" +
    "        run(function () {\n" +
    "          return go(function () {\n" +
    "            var pageRevision = reset(title);\n" +
    "            main.className = \"detail-page fork-collection-page fork-tmdb-page\";\n" +
    "            return build(main, function () { return pageRevision === revision; });\n" +
    "          });\n" +
    "        });\n" +
    "      },\n" +
    "    });\n" +
    "  }\n" +
    "  async function seasonsPage(seriesId) {",
  "Person page",
);

// Settings → About shows the exact release (e.g. v0.2.91.post202611031937), not only the app name.
await patch(
  "app.js",
  '    var about = section("About", "Ember for Jellyfin" + (P.appVersion && P.appVersion() ? " · v" + P.appVersion() : ""));',
  '    var about = section("About", "Wholphin for Jellyfin · " + (window.WHOLPHIN_RELEASE || (P.appVersion && P.appVersion() ? "v" + P.appVersion() : "")));',
  "Exact release in About",
);

// Leaving the app: Back on the start page asks with an own dialog (fork/exit.js); the TV does not
// show window.confirm, so Back did nothing.
await patch(
  "app.js",
  '      if (window.confirm("Exit Ember?")) window.close();',
  "      if (window.WholphinExit) window.WholphinExit();\n" +
    '      else if (window.confirm("Exit Ember?")) window.close();',
  "Exit dialog",
);
// Fire TV has its own exit (fork/firetv.mjs); the WebView shows no window.confirm either.
await patch(
  "app.js",
  '      if (window.confirm("Exit Ember?")) P.exit();',
  "      if (window.WholphinExit) window.WholphinExit(P.exit);\n" +
    '      else if (window.confirm("Exit Ember?")) P.exit();',
  "Exit dialog with the platform's exit",
);

// Theme music (fork/playback/theme.js): detail pages and the season view report their item.
await patch(
  "app.js",
  "    if (liveProgram) item.IsLiveProgram = true;",
  "    if (liveProgram) item.IsLiveProgram = true;\n" +
    "    else if (window.WholphinTheme) window.WholphinTheme(item);",
  "Theme music on detail pages",
);
await patch(
  "app.js",
  '    main.className = "detail-page season-browser";',
  '    main.className = "detail-page season-browser";\n' +
    '    if (window.WholphinTheme) window.WholphinTheme({ Id: context.seriesId, Type: "Series" });',
  "Theme music in the season view",
);

// Skipping segments comes from the original (intro and outro). The fork adds recaps and
// previews, which the Intro Skipper plugin also marks, each with its own setting.
await patch(
  "core.js",
  '      return s && (s.Type === "Intro" || s.Type === "Outro") &&',
  '      return s && (s.Type === "Intro" || s.Type === "Recap" || s.Type === "Outro" || s.Type === "Preview") &&',
  "Recaps and previews as segments",
);
// Jellyfin rejects or ignores a comma list in IncludeSegmentTypes (no segments at all),
// so all segments are loaded and mediaSegments() in core.js picks the types.
await patch(
  "app.js",
  '{IncludeSegmentTypes: "Intro,Outro"}',
  '{}',
  "Load all segments",
);
await patch(
  "app.js",
  '    ["intro", "outro"].forEach(function (kind) {',
  '    ["intro", "recap", "outro", "preview"].forEach(function (kind) {',
  "Settings for recaps and previews",
);
await patch(
  "app.js",
  '      var title = kind === "intro" ? "Skip intro" : "Skip credits",',
  '      var title = "Skip " + kind,',
  "Setting titles for recaps and previews",
);

// Season view: the series title opens the series page with all seasons and their posters,
// as in Plex. Reachable with the remote from the season tabs (down) or the episodes (up).
await patch(
  "app.js",
  "    heading.textContent = context.title;",
  "    heading.textContent = \"\";\n" +
    "    var forkSeries = button(context.title, function () {\n" +
    "      return go(function () { return detail(context.seriesId); });\n" +
    "    }, heading);\n" +
    "    forkSeries.className = \"fork-series-link\";\n" +
    "    forkSeries.setAttribute(\"data-no-i18n\", \"\");",
  "Series title opens the series page",
);
await patch(
  "app.js",
  "          else if (key === 40) focusContent(Array.prototype.find.call(grid.children, function (card) {",
  "          else if (key === 40 && forkSeries) focusContent(forkSeries);\n" +
    "          else if (key === 40) focusContent(Array.prototype.find.call(grid.children, function (card) {",
  "Season tabs down to the series title",
);
await patch(
  "app.js",
  "        if (grid.contains(active) && key === 38) {",
  "        if (active === forkSeries && (key === 38 || key === 40)) {\n" +
    "          if (key === 38) focusContent(tabs.querySelector('[aria-selected=\"true\"]'));\n" +
    "          else focusContent(Array.prototype.find.call(grid.children, function (card) {\n" +
    "            return selected && card.dataset.item === selected.Id;\n" +
    "          }) || grid.querySelector(\".card\"));\n" +
    "          return true;\n" +
    "        }\n" +
    "        if (grid.contains(active) && key === 38 && forkSeries) {\n" +
    "          focusContent(forkSeries);\n" +
    "          return true;\n" +
    "        }\n" +
    "        if (grid.contains(active) && key === 38) {",
  "Series title between season tabs and episodes",
);

// Season view: no "All seasons" button (the series title does that), the subtitle choice sits
// in the button row instead of a row of its own. Down from the buttons leads to the cast.
await patch(
  "app.js",
  '    var subtitleMount = el("div", null, main),',
  '    var subtitleMount = el("div", null, actions),',
  "Season view: subtitles in the button row",
);
await patch(
  "app.js",
  '    if (context.seasons.length > 1) button("All seasons", function () {',
  '    subtitleMount.className = "fork-subtitle-action";\n' +
    "    actions.appendChild(subtitleMount);\n" +
    // Trailer of this season from Plex, if there is one (fork/trailer.js).
    "    if (window.WholphinTrailer) {\n" +
    "      var forkSeason = context.seasons.find(function (s) { return s.Id === id; });\n" +
    "      if (forkSeason && forkSeason.IndexNumber != null)\n" +
    "        request(\"/Users/\" + session.user + \"/Items/\" + context.seriesId).then(function (series) {\n" +
    "          if (valid()) window.WholphinTrailer.season(actions, series, forkSeason.IndexNumber, favorite);\n" +
    "        }, function () {});\n" +
    "    }\n" +
    '    if (false) button("All seasons", function () {',
  "Season view: no All seasons button",
);
// Side navigation: filled icons as in Wholphin for Android TV (fork/navicons.js); collections,
// playlists and music libraries get icons of their own instead of the folder.
await patch(
  "app.js",
  "      b.appendChild(navIcon(icon));",
  "      b.appendChild(window.WholphinNavIcon ? window.WholphinNavIcon(icon, key) : navIcon(icon));",
  "Navigation: filled icons",
);
await patch(
  "app.js",
  '        item.CollectionType === "movies" ? "movies" : item.CollectionType === "tvshows" ? "tv" : "folder",',
  '        item.CollectionType === "movies" ? "movies" : item.CollectionType === "tvshows" ? "tv" :\n' +
    '          item.CollectionType === "boxsets" ? "collections" : item.CollectionType === "playlists" ? "playlists" :\n' +
    '          item.CollectionType === "music" ? "music" : "folder",',
  "Navigation: icons for collections, playlists and music",
);
// Season view as in Wholphin for Android TV: the chosen episode keeps a frame while the focus is
// on the buttons, and choosing an episode plays it at once (resuming where it stopped).
await patch(
  "app.js",
  "      selected = item;",
  "      selected = item;\n" +
    "      Array.prototype.forEach.call(grid.children, function (card) {\n" +
    '        card.classList.toggle("fork-current", card.dataset.item === item.Id);\n' +
    "      });",
  "Season view: frame on the chosen episode",
);
await patch(
  "app.js",
  "    function activateEpisode(item) {",
  "    function activateEpisode(item) {\n" +
    "      if (item) {\n" +
    "        select(item);\n" +
    "        var forkFrame = stack[stack.length - 1];\n" +
    "        if (forkFrame) forkFrame.focus = item.Id;\n" +
    "        return play(item, (item.UserData && item.UserData.PlaybackPositionTicks) || 0, true, false,\n" +
    "          episodeSubtitles ? episodeSubtitles.options() : {});\n" +
    "      }",
  "Season view: choosing an episode plays it",
);
// Watched tick top right, right next to the episode number, instead of top left.
await patch(
  "app.js",
  "    // Watched history and an in-progress rewatch can both be present.",
  '    var forkNumber = art.querySelector(".episode-badge"),\n' +
    '      forkTick = art.querySelector(".watched-badge");\n' +
    "    if (forkNumber) {\n" +
    '      var forkCorner = art.querySelector(".fork-corner") || el("span", null, art);\n' +
    '      forkCorner.className = "fork-corner";\n' +
    "      if (forkTick) forkCorner.appendChild(forkTick);\n" +
    "      forkCorner.appendChild(forkNumber);\n" +
    "    }\n" +
    "    // Watched history and an in-progress rewatch can both be present.",
  "Watched tick next to the episode number",
);
await patch(
  "app.js",
  "        if (actions.contains(active) && key === 38) {",
  "        if (actions.contains(active) && key === 40 && !active.closest(\"#detail-subtitle-menu\")) {\n" +
    '          var forkCast = main.querySelector(".cast-row");\n' +
    "          if (forkCast) {\n" +
    "            forkCast.castReturnFocus = active;\n" +
    '            focusContent(forkCast.querySelector("figure"));\n' +
    "          }\n" +
    "          return true;\n" +
    "        }\n" +
    "        if (actions.contains(active) && key === 38) {",
  "Season view: buttons down to the cast",
);

// Categories of a library (collections, genres, studios): scrolling waited at the end of every 24
// entries, and the collections tab then asked the server about each one ("Checking collections…").
// Now the next rows load well ahead, all collections are checked in the background right away, and
// those with matching titles are remembered (the others are asked again every time).
await patch(
  "app.js",
  `      status.textContent =
        tab === "collections"
          ? "Checking collections for " + contentName + "…"
          : "Loading…";`,
  `      status.textContent = grid.children.length
        ? ""
        : tab === "collections"
          ? "Checking collections for " + contentName + "…"
          : "Loading…";`,
  "Categories: loading text only while nothing is shown",
);
await patch(
  "app.js",
  `              if (!checked.has(entry.Id)) {
                var contents = await request(
                  "/Users/" + session.user + "/Items",
                  {
                    ParentId: entry.Id,
                    Recursive: true,
                    IncludeItemTypes: contentType,
                    Limit: 1,
                    EnableTotalRecordCount: false,
                  },
                );
                if (!valid()) return;
                checked.set(
                  entry.Id,
                  (contents.Items || []).some(function (item) {
                    return item.Type === contentType;
                  }),
                );
              }`,
  `              if (!checked.has(entry.Id)) {
                var matches = await forkCheck(entry.Id);
                if (!valid()) return;
                checked.set(entry.Id, matches);
              }`,
  "Collections tab: shared check",
);
await patch("app.js", "Promise.allSettled([worker(), worker()]);", "Promise.allSettled([worker(), worker(), worker(), worker()]);", "Collections tab: four checks at a time");
await patch(
  "app.js",
  `      ids = new Set(),
      checked = new Map();
`,
  `      ids = new Set(),
      checked = new Map(),
      forkChecks = {},
      forkKnown = {},
      forkKey = accountKey("fork-collections-" + contentType),
      forkAhead = false;
    if (tab === "collections")
      try {
        (JSON.parse(localStorage.getItem(forkKey)) || []).forEach(function (id) { forkKnown[id] = true; });
      } catch (_) {}
    function forkCheck(id) {
      return forkKnown[id] ? Promise.resolve(true) : forkAsk(id);
    }
    function forkAsk(id) {
      if (!forkChecks[id]) {
        forkChecks[id] = request("/Users/" + session.user + "/Items", {
          ParentId: id,
          Recursive: true,
          IncludeItemTypes: contentType,
          Limit: 1,
          EnableTotalRecordCount: false,
        }).then(function (contents) {
          return (contents.Items || []).some(function (item) { return item.Type === contentType; });
        });
        forkChecks[id].catch(function () { delete forkChecks[id]; });
      }
      return forkChecks[id];
    }
    // All collections in the background, three at a time; the visible ones are asked by load().
    async function forkPrefetch() {
      if (forkAhead || tab !== "collections" || tvCategories.forkFresh === forkKey) return; // once per start
      forkAhead = true;
      try {
        var all = (await request("/Users/" + session.user + "/Items", { IncludeItemTypes: "BoxSet", Recursive: true, SortBy: "SortName", SortOrder: "Ascending", EnableImages: false, EnableUserData: false })).Items || [],
          next = 0,
          found = [];
        async function ask() {
          while (next < all.length && valid()) {
            var id = all[next++].Id;
            if (await forkAsk(id)) found.push(id); // asked again, so that changes on the server show up next time
          }
        }
        await Promise.all([ask(), ask(), ask()]);
        if (!valid()) return;
        localStorage.setItem(forkKey, JSON.stringify(found));
        tvCategories.forkFresh = forkKey;
      } catch (_) {}
    }
`,
  "Collections tab: check everything in the background",
);
await patch(
  "app.js",
  `          !failed &&
          status.getBoundingClientRect().top <
            main.getBoundingClientRect().bottom + 300
        )
          load();`,
  `          !failed &&
          status.getBoundingClientRect().top <
            main.getBoundingClientRect().bottom + 1600
        )
          load();
        else if (valid() && !failed) forkPrefetch();`,
  "Categories: load further ahead",
);
await patch(
  "app.js",
  `        !failed &&
        status.getBoundingClientRect().top <
          main.getBoundingClientRect().bottom + 300
      )
        load();`,
  `        !failed &&
        status.getBoundingClientRect().top <
          main.getBoundingClientRect().bottom + 1600
      )
        load();`,
  "Categories: load further ahead while scrolling",
);
// Collections tab of a library: a collection opens its own page, not a filtered listing.
await patch(
  "app.js",
  "        cards(fresh, grid, null, grid, function (entry) {",
  "        cards(fresh, grid, null, grid, function (entry) {\n" +
    "          if (tab === \"collections\") return go(function () { return forkCollection(entry); });",
  "Collections tab opens the collection page",
);
// The "Collections" row on a movie page opens the same collection page.
await patch(
  "app.js",
  "              return listing(collection.Id, collection.Name, false, null, null, null, true);",
  "              return forkCollection(collection);",
  "Collection row of a movie opens the collection page",
);

// Movie page: the subtitle choice sits in the button row, as in the season view. It stays last
// when the app adds more buttons later.
await patch(
  "app.js",
  "      var detailSubtitleOptions = subtitles.options;",
  "      var detailSubtitleOptions = subtitles.options;\n" +
    "      var forkSubtitles = subtitlePicker.closest(\".detail-subtitle-settings\");\n" +
    "      if (forkSubtitles) {\n" +
    "        var forkMount = el(\"div\", null, actions);\n" +
    "        forkMount.className = \"fork-subtitle-action\";\n" +
    "        forkMount.appendChild(forkSubtitles);\n" +
    "        new MutationObserver(function () {\n" +
    "          if (actions.lastElementChild !== forkMount) actions.appendChild(forkMount);\n" +
    "        }).observe(actions, { childList: true });\n" +
    "      }",
  "Movie page: subtitles in the button row",
);
// The subtitle choice moves to the end only after the page is built: until then it was the first
// button and became the main action (focus on it, «Play from beginning» with the replay icon).
await patch(
  "app.js",
  '    var firstAction = actions.querySelector("button");',
  "    var firstAction = Array.prototype.find.call(actions.querySelectorAll(\"button\"), function (b) {\n" +
    '      return !b.closest(".fork-subtitle-action");\n' +
    "    });",
  "main action is never the subtitle choice",
);
// Series page: the cursor goes to «Play» / «Resume» once the next episode is known (the original
// put it on the episode card).
await patch(
  "app.js",
  "          target.focus();\n          main.scrollTop = 0;",
  "          (seriesPlay && seriesPlay.isConnected && !seriesPlay.disabled ? seriesPlay : target).focus();\n          main.scrollTop = 0;",
  "Series page: focus on Play",
);
// A title not started yet plays with «Play»: «from beginning» only next to «Resume».
await patch(
  "app.js",
  '      var startButton = button(\n        "Play from beginning",',
  '      var startButton = button(\n        ticks ? "Play from beginning" : "Play",',
  "Play instead of Play from beginning",
);
await patch(
  "app.js",
  '                labelAction(startButton, "Play from beginning");',
  '                labelAction(startButton, "Play");',
  "Play after the position was cleared",
);
// Remote on the subtitle choice in a button row: left to the button before it, right stays, down to
// the cast, up like the other buttons (the original sent every direction to the first button).
// Handled before the app's own key handler, which would move the focus a second time.
await patch(
  "app.js",
  "  async function seasonsPage(seriesId) {",
  "  function forkSubtitleKey(key, e) {\n" +
    "    var picker = document.activeElement, mount = picker.closest(\".fork-subtitle-action\");\n" +
    "    if (!mount || key < 37 || key > 40) return false;\n" +
    "    e.preventDefault();\n" +
    "    var first = mount.parentNode.querySelector(\"button\");\n" +
    "    if (key === 37 && mount.previousElementSibling) focusContent(mount.previousElementSibling);\n" +
    "    else if (key === 40) {\n" +
    "      var cast = main.querySelector(\".cast-row\");\n" +
    "      if (cast) { cast.castReturnFocus = picker; focusContent(cast.querySelector(\"figure\")); }\n" +
    "    } else if (key === 38 && first && first !== picker) {\n" +
    "      first.focus();\n" +
    "      first.dispatchEvent(new KeyboardEvent(\"keydown\", { keyCode: 38, which: 38, bubbles: true, cancelable: true }));\n" +
    "    }\n" +
    "    return true;\n" +
    "  }\n" +
    "  window.addEventListener(\"keydown\", function (e) {\n" +
    "    var active = document.activeElement;\n" +
    "    if (active && active.id === \"detail-subtitles\" && (!playing || livePreview) && forkSubtitleKey(P.keyCode(e), e)) e.stopPropagation();\n" +
    "  }, true);\n" +
    "  async function seasonsPage(seriesId) {",
  "Subtitle choice in the row: arrow keys",
);

// Up from the buttons of a movie led to the subtitle choice above them; it is in the row now.
await patch(
  "app.js",
  '    if ((!playing || livePreview) && main.classList.contains("movie-detail") && key === 38 && active.closest(".actions")) {',
  '    if ((!playing || livePreview) && main.classList.contains("movie-detail") && key === 38 && active.closest(".actions") && !main.querySelector(".fork-subtitle-action")) {',
  "Movie page: up from the buttons",
);

// Collections show how many movies they hold ("3 movies") instead of a year: requests that load
// only collections (the collections tab) also ask Jellyfin for the number of children. Other
// lists are left alone, the count costs the server work per item.
await patch(
  "app.js",
  "  async function api(path, values, body, method, options) {",
  "  async function api(path, values, body, method, options) {\n" +
    "    if (values && values.IncludeItemTypes === \"BoxSet\" && values.Fields && !/ChildCount/.test(values.Fields))\n" +
    "      values = Object.assign({}, values, { Fields: values.Fields + \",ChildCount\" });",
  "Collections: ask for the number of movies",
);
await patch(
  "app.js",
  "        : item.ProductionYear;",
  "        : item.Type === \"BoxSet\"\n" +
    // Card subtitles are not translated at runtime (titles live there), so it is translated here.
    "        ? (item.ChildCount ? (window.wholphinI18n ? window.wholphinI18n.t : String)(item.ChildCount + (item.ChildCount === 1 ? \" movie\" : \" movies\")) : \"\")\n" +
    "        : item.ProductionYear;",
  "Collections: number of movies instead of a year",
);

// Collection cards drop the word "Filmreihe" (see forkShortName).
await patch(
  "app.js",
  '      el("span", item.SeriesName || item.Name, b).className = "card-title";',
  '      el("span", item.SeriesName || (item.Type === "BoxSet" ? forkShortName(item.Name) : item.Name), b).className = "card-title";',
  "Collection cards without Filmreihe",
);

// Player options skip hidden buttons: done by the original since 0.2.119.

// Voice search: "Spiele …" (or "Spiel …", "Abspielen …") plays the title, as "Play …" does.
await patch(
  "app.js",
  "            var command = /^play\\s+(.+)$/i.exec(spoken);",
  "            var command = /^(?:play|spiele?|abspielen)\\s+(.+)$/i.exec(spoken);",
  "Voice search: German play command",
);

// The app's cards and home preview for fork rows such as "Coming soon" (fork/upcoming.js).
await patch(
  "app.js",
  "  function previewItem(item, card) {",
  "  window.WholphinUi = { cards: cards, previewItem: previewItem, setBackdrop: setBackdrop, api: api, user: function () { return session && session.user; } };\n" +
    "  function previewItem(item, card) {",
  "Cards for fork rows",
);

// Rewind on resume (fork/extras.js): resuming starts a few seconds before the saved position.
await patch(
  "app.js",
  "      var decoder = decoderOptions(),",
  "      if (!live && !options.trackChange && ticks > 0 && window.WholphinResumeRewind)\n" +
    "        ticks = Math.max(0, ticks - window.WholphinResumeRewind() * 10000000);\n" +
    "      var decoder = decoderOptions(),",
  "Rewind on resume",
);
// List view as in Plex (fork/extras.js): cards keep their item for year, runtime and description,
// and library pages load the description with the items.
await patch(
  "app.js",
  '      b.setAttribute("aria-label", item.Name);',
  '      b.setAttribute("aria-label", item.Name);\n' +
    "      b.forkItem = item;",
  "Cards keep their item",
);
await patch(
  "app.js",
  '            seasonContext ? { Fields: "Overview,PrimaryImageAspectRatio" } : {},',
  '            seasonContext ? { Fields: "Overview,PrimaryImageAspectRatio" } : { Fields: "Overview,ChildCount" },',
  "Library pages load descriptions",
);
// List view of libraries (fork/extras.js): the virtual grid needs the list's row height.
await patch(
  "app.js",
  "      rowHeight = width * (seasonContext ? 0.5625 : 1.5) + 75 + 32;",
  "      rowHeight = window.WholphinListRow && main.classList.contains(\"fork-list-view\") && !seasonContext\n" +
    "        ? window.WholphinListRow\n" +
    "        : width * (seasonContext ? 0.5625 : 1.5) + 75 + 32;",
  "Library list view",
);

// App entry on the TV: own ID, so it installs next to the original.
const info = JSON.parse(await fs.readFile(path.join(out, "appinfo.json"), "utf8"));
for (const f of [info.icon, info.largeIcon]) await fs.rm(path.join(out, f), { force: true });
await fs.copyFile(path.join(fork, "assets/wholphin-icon.png"), path.join(out, "wholphin-icon.png"));
await fs.copyFile(path.join(fork, "assets/wholphin-large-icon.png"), path.join(out, "wholphin-large-icon.png"));
Object.assign(info, {
  id: APP_ID,
  title: "Wholphin",
  vendor: "brunoz78",
  icon: "wholphin-icon.png",
  largeIcon: "wholphin-large-icon.png",
  iconColor: "#21172f",
});
await fs.writeFile(path.join(out, "appinfo.json"), JSON.stringify(info, null, 2) + "\n");
console.log(`Wholphin ${info.version} (${APP_ID}) in ${path.relative(root, out)}`);

if (process.argv.includes("--package")) {
  const ares = process.env.ARES_PACKAGE || (process.platform === "win32" ? "ares-package.cmd" : "ares-package");
  run(ares, ["dist/webos", "-o", "dist"], process.platform === "win32");
}
