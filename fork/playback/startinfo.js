/* Fork addition: at the start of a video, a short note shows how it plays – picture, sound and
   whether the server converts anything, e.g. "4K · HEVC · HDR10", "Dolby Digital+ 5.1 · Deutsch",
   "Direkte Wiedergabe". It shows again when this changes during the video (e.g. after a switch
   to compatibility). Settings → Playback → "Format at start" (on by default).
   Reads the playing session from Jellyfin like the live info (fork/playback/stats.js).
   Written for Chromium 79 (webOS 6). */
(function () {
  "use strict";
  var KEY = "wholphin-fork-start-info",
    SHOW_MS = 7000;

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
  function get(s, path) {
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
      cache: "no-store",
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }
  function playing() {
    var player = document.getElementById("player");
    return !!player && !player.hidden;
  }

  // ---- names ------------------------------------------------------------------------------
  var VIDEO = { hevc: "HEVC", h265: "HEVC", h264: "H.264", avc: "H.264", av1: "AV1", vp9: "VP9", mpeg2video: "MPEG-2", vc1: "VC-1" },
    AUDIO = {
      eac3: "Dolby Digital+",
      ac3: "Dolby Digital",
      truehd: "Dolby TrueHD",
      dts: "DTS",
      aac: "AAC",
      mp3: "MP3",
      flac: "FLAC",
      opus: "Opus",
      vorbis: "Vorbis",
      pcm_s16le: "PCM",
      pcm_s24le: "PCM",
    },
    LANGS = {
      deu: t("German", "Deutsch"),
      ger: t("German", "Deutsch"),
      gsw: t("Swiss German", "Schweizerdeutsch"),
      eng: t("English", "Englisch"),
      fra: t("French", "Französisch"),
      fre: t("French", "Französisch"),
      ita: t("Italian", "Italienisch"),
      spa: t("Spanish", "Spanisch"),
      jpn: t("Japanese", "Japanisch"),
      kor: t("Korean", "Koreanisch"),
    };
  function resolution(w, h) {
    if (!w && !h) return "";
    if (w >= 3200 || h >= 1800) return "4K";
    if (w >= 1800 || h >= 1000) return "1080p";
    if (w >= 1200 || h >= 700) return "720p";
    return "SD";
  }
  function range(type) {
    if (!type || type === "SDR") return "";
    if (/^DOVI/.test(type)) return "Dolby Vision";
    if (type === "HDR10Plus") return "HDR10+";
    return type;
  }
  function channels(n) {
    return n === 8 ? "7.1" : n === 6 ? "5.1" : n === 2 ? t("Stereo", "Stereo") : n === 1 ? "Mono" : n ? n + " ch" : "";
  }
  function codec(map, c) {
    c = String(c || "").toLowerCase();
    return map[c] || c.toUpperCase();
  }
  function join(parts) {
    return parts.filter(Boolean).join(" · ");
  }

  // ---- note ---------------------------------------------------------------------------------
  var box = null,
    hideTimer = null;
  function show(lines) {
    var player = document.getElementById("player");
    if (!player) return;
    if (!box) {
      box = document.createElement("div");
      box.id = "fork-start-info";
      box.setAttribute("data-no-i18n", "");
      box.setAttribute("role", "status");
    }
    if (box.parentNode !== player) player.appendChild(box);
    box.textContent = "";
    lines.forEach(function (l) {
      var p = document.createElement("p");
      p.textContent = l.text;
      if (l.cls) p.className = l.cls;
      box.appendChild(p);
    });
    box.classList.add("fork-start-info-on");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      if (box) box.classList.remove("fork-start-info-on");
    }, SHOW_MS);
  }
  function hide() {
    clearTimeout(hideTimer);
    if (box) box.classList.remove("fork-start-info-on");
  }

  function describe(me, item) {
    var ti = me.TranscodingInfo,
      method = me.PlayState && me.PlayState.PlayMethod,
      streams = (item && item.MediaSources && item.MediaSources[0] && item.MediaSources[0].MediaStreams) || [],
      sv =
        streams.find(function (x) {
          return x.Type === "Video";
        }) || {},
      audioIndex = me.PlayState && me.PlayState.AudioStreamIndex,
      sa =
        streams.find(function (x) {
          return x.Type === "Audio" && x.Index === audioIndex;
        }) ||
        streams.find(function (x) {
          return x.Type === "Audio" && x.IsDefault;
        }) ||
        streams.find(function (x) {
          return x.Type === "Audio";
        }) ||
        {};
    var atmos = /atmos/i.test((sa.Profile || "") + " " + (sa.DisplayTitle || "")) ? " Atmos" : "",
      lang = sa.Language ? LANGS[sa.Language] || sa.Language.toUpperCase() : "",
      videoDirect = method === "DirectPlay" || (ti && ti.IsVideoDirect),
      audioDirect = method === "DirectPlay" || (ti && ti.IsAudioDirect);
    var video = join([resolution(sv.Width, sv.Height), codec(VIDEO, sv.Codec), range(sv.VideoRangeType)]),
      audio = join([codec(AUDIO, sa.Codec) + atmos + (channels(sa.Channels) ? " " + channels(sa.Channels) : ""), lang]);
    var mode, cls = "";
    if (method === "DirectPlay") mode = t("Direct play", "Direkte Wiedergabe");
    else if (!ti) mode = method === "DirectStream" ? t("Direct stream", "Direktes Streaming") : t("Server stream", "Über den Server");
    else if (videoDirect && audioDirect) mode = t("Direct stream (repackaged)", "Direkt, nur neu verpackt");
    else {
      var parts = [];
      if (!videoDirect)
        parts.push(
          t("picture → ", "Bild → ") +
            join([resolution(ti.Width, ti.Height), codec(VIDEO, ti.VideoCodec)]),
        );
      if (!audioDirect)
        parts.push(t("sound → ", "Ton → ") + codec(AUDIO, ti.AudioCodec) + (channels(ti.AudioChannels) ? " " + channels(ti.AudioChannels) : ""));
      mode = t("Converted: ", "Umgewandelt: ") + parts.join(", ");
      cls = "fork-start-info-warn";
    }
    return {
      key: [method, videoDirect, audioDirect, ti && ti.VideoCodec, ti && ti.AudioCodec, ti && ti.Height, audioIndex].join("|"),
      lines: [{ text: video }, { text: audio }, { text: mode, cls: cls }],
    };
  }

  // ---- watching playback ----------------------------------------------------------------------
  var poll = null,
    item = null,
    itemId = null,
    lastKey = null,
    shownFor = null;
  function stop() {
    clearInterval(poll);
    poll = null;
    lastKey = null;
    shownFor = null;
    hide();
  }
  function check() {
    if (!playing() || !enabled()) return stop();
    var s = session();
    if (!s || !s.token) return;
    get(s, "/Sessions?DeviceId=" + encodeURIComponent(localStorage.getItem("wholphin-device") || ""))
      .then(function (sessions) {
        var device = localStorage.getItem("wholphin-device"),
          me = (sessions || []).find(function (x) {
            return x.DeviceId === device && x.NowPlayingItem;
          });
        if (!me || !playing()) return;
        var id = me.NowPlayingItem.Id;
        if (id !== itemId) {
          itemId = id;
          item = null;
          lastKey = null;
          shownFor = null;
          return get(s, "/Users/" + s.user + "/Items/" + id).then(function (data) {
            if (itemId === id) item = data;
          });
        }
        if (!item) return;
        // Wait until the server reports how it delivers the video.
        var method = me.PlayState && me.PlayState.PlayMethod;
        if (!method || (method === "Transcode" && !me.TranscodingInfo)) return;
        var d = describe(me, item);
        if (d.key === lastKey) return;
        lastKey = d.key;
        // A new video, or the delivery changed (e.g. a switch to compatibility): show it.
        shownFor = id;
        show(d.lines);
      })
      .catch(function () {});
  }
  function watch() {
    if (playing() && enabled()) {
      if (!poll) {
        poll = setInterval(check, 2000);
        check();
      }
    } else if (poll || box) stop();
  }
  var player = document.getElementById("player");
  if (player) new MutationObserver(watch).observe(player, { attributes: true, attributeFilter: ["hidden"] });
  document.addEventListener("visibilitychange", watch);
  watch();

  // ---- setting ----------------------------------------------------------------------------
  var main = document.getElementById("main");
  function mountSetting() {
    if (!main || !main.classList.contains("settings-page") || document.getElementById("fork-start-info-row")) return;
    var anchor = document.getElementById("fork-theme-row") || document.getElementById("fork-rewind-row");
    if (!anchor) return;
    var row = document.createElement("button");
    row.className = "setting-row";
    row.id = "fork-start-info-row";
    row.setAttribute("data-no-i18n", "");
    row.innerHTML =
      '<span class="setting-copy"><span class="setting-title"></span><span class="setting-description"></span></span><span class="setting-value"></span>';
    row.querySelector(".setting-title").textContent = t("Format at start", "Format beim Start zeigen");
    row.querySelector(".setting-description").textContent = t(
      "Shows picture, sound and whether the server converts anything for a few seconds when a video starts.",
      "Zeigt beim Start eines Videos ein paar Sekunden Bild, Ton und ob der Server etwas umwandelt.",
    );
    function render() {
      var v = enabled() ? t("On", "Ein") : t("Off", "Aus");
      row.querySelector(".setting-value").textContent = v;
      row.setAttribute("aria-label", t("Format at start", "Format beim Start zeigen") + ": " + v);
    }
    row.onclick = function () {
      try {
        localStorage.setItem(KEY, enabled() ? "0" : "1");
      } catch (_) {}
      render();
      watch();
    };
    render();
    anchor.parentNode.insertBefore(row, anchor.nextSibling);
  }
  if (main) new MutationObserver(mountSetting).observe(main, { childList: true, subtree: true });
})();
