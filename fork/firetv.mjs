// Fork addition: builds the Fire TV app as "Wholphin" from the patched webOS build.
// The original builds its Fire TV app from the same interface; this script does the same with
// the fork's interface (German UI, Plex trailers, …) and leaves the original's files untouched:
// the Android project is copied to dist/firetv-project and branded there.
//   node fork/build.mjs && node fork/firetv.mjs            web part in dist/firetv
//   node fork/firetv.mjs --package                          also the APK (needs JDK 17 + Android SDK)
// Signing: WHOLPHIN_KEYSTORE (PKCS12 file) and WHOLPHIN_KEYSTORE_PASSWORD give a release APK that
// installs over the previous one; without them a debug APK is built.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { transformAsync } from "@babel/core";

const require = createRequire(import.meta.url),
  root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
  fork = path.join(root, "fork"),
  web = path.join(root, "dist/webos"),
  out = path.join(root, "dist/firetv"),
  project = path.join(root, "dist/firetv-project"),
  APP_ID = "ch.brunoz78.wholphin",
  REPO = "brunoz78/Wholphin-webOS";

// Release name and version code: the code counts minutes since 2026 from the release stamp, so
// every release installs over the one before.
const version = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8")).version,
  now = new Date().toISOString().replace(/\D/g, "").slice(0, 12),
  release = (process.env.FORK_RELEASE || `v${version}.post${now}`).replace(/^v/, ""),
  stamp = (release.match(/\.post(\d{12})$/) || [])[1];
if (!stamp) throw new Error(`Release name ${release} has no .postYYYYMMDDHHMM stamp`);
const versionCode = Math.round(
  (Date.UTC(+stamp.slice(0, 4), +stamp.slice(4, 6) - 1, +stamp.slice(6, 8), +stamp.slice(8, 10), +stamp.slice(10, 12)) -
    Date.UTC(2026, 0, 1)) / 60000,
);

// ---- web part: the fork's webOS build, adapted as tools/build.mjs does for Fire TV ----------
try {
  await fs.access(path.join(web, "app.js"));
} catch (_) {
  throw new Error("dist/webos is missing: run node fork/build.mjs first");
}
await fs.rm(out, { recursive: true, force: true });
await fs.cp(web, out, { recursive: true });
// LG only: app entry, codec profile of the TV's browser player, PGS drawn in the browser
// (the Fire TV player decodes and shows subtitles itself).
for (const f of ["appinfo.json", "wholphin-icon.png", "wholphin-large-icon.png", "codecs.js", "pgs.js"])
  await fs.rm(path.join(out, f), { force: true });
const platformFiles = ["platform.js", "playback.js", "firetv.css"];
for (const f of platformFiles) await fs.copyFile(path.join(root, "platforms/firetv", f), path.join(out, f));

// A video the Fire TV cannot decode (e.g. AV1 on the Fire TV Stick 4K) made the original fall back
// to its compatibility profile: H.264 and stereo AAC. The fork keeps the device profile instead:
// the server converts only the video (HEVC with HDR when the server allows HEVC encoding, else
// H.264), and audio the Fire TV can play (E-AC-3 5.1, …) stays as it is.
{
  const p = path.join(out, "playback.js");
  let code = (await fs.readFile(p, "utf8")).replace(/\r\n/g, "\n");
  const steps = [
    [
      '    if (!support || !(caps.audio || []).length) return { native: false, reason: "No matching device decoder capability" };',
      '    if (!(caps.audio || []).length) return { native: false, reason: "No matching device decoder capability" };\n' +
        "    if (!support) {\n" +
        '      if (!(caps.videos || []).some(function (v) { return v.codec === "hevc" || v.codec === "h264"; }))\n' +
        '        return { native: false, reason: "No matching device decoder capability" };\n' +
        "      if (!nativeSubtitle(source, index == null ? -1 : index))\n" +
        '        return { native: false, reason: "Selected subtitles require server conversion" };\n' +
        '      return { native: true, reason: "Server converts the video for the Fire TV decoder, audio stays" };\n' +
        "    }",
    ],
    // HDR on a display without HDR (or a switched-off HDR format): the original went to its
    // compatibility profile too; the server tone-maps HDR to SDR instead and audio stays.
    [
      '    if ((caps.blockedRanges || []).indexOf(range) >= 0) return {native: false, reason: "This HDR format is disabled on this device"};',
      "    var toneMapped = nativeSubtitle(source, index == null ? -1 : index)\n" +
        '      ? { native: true, reason: "Server tone-maps HDR to SDR for this display, audio stays" }\n' +
        '      : { native: false, reason: "Selected subtitles require server conversion" };\n' +
        "    if ((caps.blockedRanges || []).indexOf(range) >= 0) return toneMapped;",
    ],
    [
      '      return { native: false, reason: "Video range is not supported by the connected display" };',
      "      return toneMapped;",
    ],
    // Converted video as MPEG-TS instead of fragmented MP4: after a seek Media3 failed on
    // Jellyfin's fMP4 segments ("Top bit not zero") and the app fell back to compatibility.
    [
      'fallback.TranscodingProfiles.unshift({ Container: "mp4", Type: "Video"',
      'fallback.TranscodingProfiles.unshift({ Container: "ts", Type: "Video"',
    ],
    [
      'VideoCodec: remux.join(","),',
      'VideoCodec: remux.slice().sort(function (a, b) { return (b === "hevc") - (a === "hevc"); }).join(","),',
    ],
    [
      'AudioCodec: audio.filter(function (a) { return ["aac", "ac3", "eac3"].indexOf(a) >= 0; }).join(",") || "aac",',
      'AudioCodec: ["eac3", "ac3", "aac"].filter(function (a) { return audio.indexOf(a) >= 0; }).join(",") || "aac",',
    ],
    // Dolby Vision profile 10 on AV1 has an HDR10-compatible base layer like profile 8 on HEVC:
    // a display with HDR10 plays that base layer instead of having the server convert it.
    [
      '    if (!video || String(video.Codec).toLowerCase() !== "hevc" ||',
      '    var codec = String(video && video.Codec).toLowerCase();\n' +
        '    if (!video || (codec !== "hevc" && codec !== "av1") ||',
    ],
    [
      '        !(caps.videos || []).some(function (v) { return v.codec === "hevc" && v.bitDepth >= 10; })) return false;',
      '        !(caps.videos || []).some(function (v) { return v.codec === codec && v.bitDepth >= 10; })) return false;',
    ],
    [
      "      Number(video.DvProfile) === 8 && Number(video.DvBlSignalCompatibilityId) === 1;",
      "      Number(video.DvProfile) === (codec === \"av1\" ? 10 : 8) && Number(video.DvBlSignalCompatibilityId) === 1;",
    ],
    // When the server remuxes or converts (e.g. DTS audio → AC-3), it drops text subtitles from the
    // MPEG-TS stream and the player got no subtitle track at all. The selected text track now goes
    // to the player as a side file that Jellyfin extracts from the video.
    [
      '    if (!nativeMode || selected.method !== "DirectPlay") return result;',
      "    if (!nativeMode) return result;\n" +
        '    if (selected.method !== "DirectPlay") {\n' +
        "      var chosen = !cues && subtitleIndex >= 0 && metadata && context ? subtitle(metadata, subtitleIndex) : null,\n" +
        "        codec = chosen && String(chosen.Codec).toLowerCase(),\n" +
        '        file = chosen && (sidecar[codec] || (codec === "mov_text" ? sidecar.srt : null));\n' +
        "      if (file) {\n" +
        '        result.external = [{ index: chosen.Index, mime: file[1], language: chosen.Language || "und",\n' +
        '          url: context.server + "/Videos/" + encodeURIComponent(context.itemId) + "/" + encodeURIComponent(metadata.Id) + "/Subtitles/" + chosen.Index + "/Stream." + file[0] + "?api_key=" + encodeURIComponent(context.token) }];\n' +
        "        result.externalIndex = chosen.Index;\n" +
        "      }\n" +
        "      return result;\n" +
        "    }",
    ],
    // DTS and TrueHD: no Android TV decodes them itself, so the server converted the audio (and
    // PGS subtitles got lost). The app brings its own decoder (FFmpeg extension of Media3); it can
    // be switched off under Settings → Device, e.g. for a soundbar that takes surround only as Dolby.
    [
      "    result.blockedRanges = blocked;",
      "    var ownAudio = caps.softwareAudio || [];\n" +
        '    try { if (localStorage.getItem("wholphin-fork-audio-decoder") === "off") ownAudio = []; } catch (_) {}\n' +
        "    if (ownAudio.length) {\n" +
        "      result.audio = (caps.audio || []).concat(ownAudio.filter(function (codec) { return (caps.audio || []).indexOf(codec) < 0; }));\n" +
        "      result.audioChannels = Object.assign({}, caps.audioChannels);\n" +
        "      ownAudio.forEach(function (codec) { result.audioChannels[codec] = 8; });\n" +
        "    }\n" +
        "    result.blockedRanges = blocked;",
    ],
    [
      '["aac", "mp3", "flac", "opus", "vorbis", "ac3", "eac3"].indexOf(a) >= 0; }),',
      '["aac", "mp3", "flac", "opus", "vorbis", "ac3", "eac3", "dts", "truehd"].indexOf(a) >= 0; }),',
    ],
    [
      '      if (v.codec === "hevc" && v.bitDepth >= 10 && hdr10Fallback(metadata, caps) && ranges.indexOf(metadata.VideoRangeType) < 0)',
      '      if (v.bitDepth >= 10 && hdr10Fallback(metadata, caps) && v.codec === String(metadata.Codec).toLowerCase() && ranges.indexOf(metadata.VideoRangeType) < 0)',
    ],
  ];
  for (const [from, to] of steps) {
    if (!code.includes(from)) throw new Error(`playback.js changed: ${from} not found`);
    code = code.replace(from, to);
  }
  await fs.writeFile(p, code);
}

let html = await fs.readFile(path.join(out, "index.html"), "utf8");
for (const tag of ['<script src="pgs.js"></script>', '<script src="codecs.js"></script>']) {
  if (!html.includes(tag)) throw new Error(`index.html: ${tag} not found`);
  html = html.replace(tag + "\n    ", "").replace(tag, "");
}
const steps = [
  ['<link rel="stylesheet" href="style.css" />', '<link rel="stylesheet" href="style.css" /><link rel="stylesheet" href="firetv.css" />'],
  ['<script src="platform.js"></script>', '<script src="compat.js"></script>\n<script src="playback.js"></script>\n<script src="platform.js"></script>'],
  ["width=device-width,initial-scale=1", "width=1920"],
];
for (const [from, to] of steps) {
  if (!html.includes(from)) throw new Error(`index.html changed: ${from} not found`);
  html = html.replace(from, to);
}
await fs.writeFile(path.join(out, "index.html"), html);

const compat = await Promise.all(
  ["core-js-bundle/minified.js", "abortcontroller-polyfill/dist/polyfill-patch-fetch.js"].map((x) =>
    fs.readFile(require.resolve(x), "utf8"),
  ),
);
await fs.writeFile(path.join(out, "compat.js"), compat.join("\n;\n"));
for (const file of ["app.js", "core.js", "platform.js", "playback.js"]) {
  const code = await fs.readFile(path.join(out, file), "utf8");
  const compiled = await transformAsync(code, {
    filename: file,
    babelrc: false,
    configFile: false,
    sourceMaps: false,
    comments: false,
    presets: [[require.resolve("@babel/preset-env"), { targets: { chrome: "56" }, modules: false }]],
  });
  await fs.writeFile(path.join(out, file), compiled.code + "\n");
}
const licenses = await Promise.all(
  ["core-js-bundle/LICENSE", "abortcontroller-polyfill/LICENSE"].map((x) => fs.readFile(require.resolve(x), "utf8")),
);
await fs.writeFile(path.join(out, "THIRD-PARTY-LICENSES.txt"), licenses.join("\n\n"));

// ---- Android project: copy of the original's, with Wholphin's name, ID, art and updates ------
await fs.rm(project, { recursive: true, force: true });
await fs.cp(path.join(root, "platforms/firetv"), project, {
  recursive: true,
  filter: (src) => !/[\\/](build|\.gradle)([\\/]|$)/.test(path.relative(root, src)),
});
async function edit(file, pairs) {
  const p = path.join(project, file);
  // Line ends depend on the checkout (Windows: CRLF); the anchors are written with \n.
  let code = (await fs.readFile(p, "utf8")).replace(/\r\n/g, "\n");
  for (const [from, to, all] of pairs) {
    if (!code.includes(from)) throw new Error(`${file} changed: ${from} not found`);
    code = all ? code.split(from).join(to) : code.replace(from, to);
  }
  await fs.writeFile(p, code);
}
await edit("app/build.gradle", [
  ["applicationId 'tv.ember.jellyfin'", `applicationId '${APP_ID}'`],
  ["versionCode parts[0] * 1000000 + parts[1] * 10000 + parts[2]", `versionCode ${versionCode}`],
  ["versionName emberVersion", `versionName '${release}'`],
  // Voice search of the home screen: its authority follows the app ID.
  ["'tv.ember.jellyfin.search'", `'${APP_ID}.search'`],
  ["'tv.ember.jellyfin.debug.search'", `'${APP_ID}.debug.search'`],
  [
    "    compileOptions {",
    "    if (System.getenv('WHOLPHIN_KEYSTORE')) {\n" +
      "        signingConfigs {\n" +
      "            release {\n" +
      "                storeFile file(System.getenv('WHOLPHIN_KEYSTORE'))\n" +
      "                storeType 'pkcs12'\n" +
      "                storePassword System.getenv('WHOLPHIN_KEYSTORE_PASSWORD')\n" +
      "                keyAlias 'wholphin'\n" +
      "                keyPassword System.getenv('WHOLPHIN_KEYSTORE_PASSWORD')\n" +
      "            }\n" +
      "        }\n" +
      "        buildTypes.release.signingConfig signingConfigs.release\n" +
      "    }\n" +
      "    compileOptions {",
  ],
]);
// Audio decoder for DTS and TrueHD, built by .github/workflows/ffmpeg-decoder.yml for exactly the
// Media3 version of the original; a new version there needs a new build of the decoder.
const FFMPEG_MEDIA3 = "1.11.1",
  FFMPEG_SHA256 = "61b69db10b47a955b0244bc87c1cea809fb7c9e4f16661840af994c8bb5918b5";
await edit("app/build.gradle", [
  [
    `    implementation 'androidx.media3:media3-exoplayer:${FFMPEG_MEDIA3}'\n`,
    `    implementation 'androidx.media3:media3-exoplayer:${FFMPEG_MEDIA3}'\n` +
      "    implementation files('libs/media3-ffmpeg-audio.aar')\n",
  ],
]);
// The launcher keeps a tile's picture per launcher entry: a new picture needs a new entry name.
// Fire OS 6 shows a sideloaded app's banner squeezed into a square on a grey tile: the banner is
// therefore square too (dolphin with the name below). The picture is made once at installation;
// a changed picture shows only after uninstalling and installing again.
await edit("app/src/main/AndroidManifest.xml", [
  ['android:label="Ember"', 'android:label="Wholphin"', true],
  ['android:icon="@drawable/ember_launcher_tile"', 'android:icon="@drawable/ember_app_icon"', true],
  ['android:name=".EmberLauncher"', 'android:name=".WholphinLauncher3"'],
]);
const art = path.join(project, "app/src/main/res/drawable-nodpi");
await fs.copyFile(path.join(fork, "assets/firetv/wholphin_banner.png"), path.join(art, "ember_launcher_tile.png"));
await fs.copyFile(path.join(fork, "assets/firetv/wholphin_icon.png"), path.join(art, "ember_app_icon.png"));
// The app looks for updates in this fork's releases, named wholphin-firetv-<release>.apk.
const java = "app/src/main/java/tv/ember/jellyfin/";
// Prompt of the voice search, shown by Android itself (the UI translation cannot reach it).
await edit(java + "MainActivity.java", [
  ['"Say a title, or say Play followed by a title"', '"Sag einen Titel oder «Spiele» und einen Titel"'],
]);
// Side-loaded subtitle files: Media3 puts the source number in front of their track id ("1:ember-
// external-3"), so the exact comparison never found them and playback fell back to compatibility.
await edit(java + "MainActivity.java", [
  [
    '                boolean externalTrack = trackId != null && trackId.startsWith("ember-external-");',
    '                boolean externalTrack = trackId != null && trackId.contains("ember-external-");',
  ],
  [
    '                boolean chosenText = externalSubtitle >= 0 ? ("ember-external-" + externalSubtitle).equals(trackId)',
    '                boolean chosenText = externalSubtitle >= 0 ? trackId != null && (trackId.equals("ember-external-" + externalSubtitle) || trackId.endsWith(":ember-external-" + externalSubtitle))',
  ],
]);
// Text subtitles: without a style of its own the player took the system caption style (white on a
// black box). White text with a black outline and no box, as Plex shows them.
await edit(java + "MainActivity.java", [
  [
    "            video.getSubtitleView().addView(assView, new FrameLayout.LayoutParams(-1, -1));",
    "            video.getSubtitleView().addView(assView, new FrameLayout.LayoutParams(-1, -1));\n" +
      "            video.getSubtitleView().setStyle(new androidx.media3.ui.CaptionStyleCompat(android.graphics.Color.WHITE,\n" +
      "                android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT,\n" +
      "                androidx.media3.ui.CaptionStyleCompat.EDGE_TYPE_OUTLINE, android.graphics.Color.BLACK, null));",
  ],
]);
// The own audio decoder comes after the device's decoders: it only plays what they cannot.
await edit(java + "MainActivity.java", [
  [
    "            renderers.setEnableDecoderFallback(true);",
    "            renderers.setEnableDecoderFallback(true);\n" +
      "            renderers.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON);",
  ],
]);
await edit(java + "PlaybackCapabilities.java", [
  [
    '            result.put("videos", videoCache)',
    "            JSONArray softwareAudio = new JSONArray();\n" +
      "            try {\n" +
      '                if (androidx.media3.decoder.ffmpeg.FfmpegLibrary.supportsFormat("audio/vnd.dts")) softwareAudio.put("dts");\n' +
      '                if (androidx.media3.decoder.ffmpeg.FfmpegLibrary.supportsFormat("audio/true-hd")) softwareAudio.put("truehd");\n' +
      "            } catch (LinkageError ignored) { /* No build for this processor. */ }\n" +
      '            result.put("softwareAudio", softwareAudio);\n' +
      '            result.put("videos", videoCache)',
  ],
]);
// Theme music (fork/playback/theme.js) plays through Android's own MediaPlayer: the web view's
// player refuses the theme files, and Web Audio crashes its renderer.
await edit(java + "MainActivity.java", [
  [
    "        @JavascriptInterface public String appVersion() { return BuildConfig.VERSION_NAME; }",
    "        @JavascriptInterface public String appVersion() { return BuildConfig.VERSION_NAME; }\n" +
      "        private android.media.MediaPlayer themePlayer;\n" +
      "        private float themeVolume;\n" +
      "        private int themeToken;\n" +
      "        @JavascriptInterface public void themePlay(String url, double volume) { runOnUiThread(() -> startTheme(url, (float) volume)); }\n" +
      "        @JavascriptInterface public void themeStop() { runOnUiThread(() -> fadeTheme(0f, true)); }\n" +
      "        @JavascriptInterface public void themePause(boolean pause) {\n" +
      "            runOnUiThread(() -> {\n" +
      "                if (themePlayer == null) return;\n" +
      "                try { if (pause) themePlayer.pause(); else themePlayer.start(); } catch (Exception ignored) {}\n" +
      "            });\n" +
      "        }\n" +
      "        private void startTheme(String url, float target) {\n" +
      "            releaseTheme();\n" +
      "            final int token = ++themeToken;\n" +
      "            try {\n" +
      "                android.media.MediaPlayer mp = new android.media.MediaPlayer();\n" +
      "                themePlayer = mp;\n" +
      "                mp.setAudioAttributes(new android.media.AudioAttributes.Builder()\n" +
      "                    .setUsage(android.media.AudioAttributes.USAGE_MEDIA)\n" +
      "                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC).build());\n" +
      "                mp.setDataSource(url);\n" +
      "                mp.setVolume(0f, 0f);\n" +
      "                mp.setOnPreparedListener(p -> {\n" +
      "                    if (token != themeToken) return;\n" +
      "                    themeVolume = 0f;\n" +
      "                    p.start();\n" +
      "                    fadeTheme(target, false);\n" +
      "                });\n" +
      "                mp.setOnCompletionListener(p -> { if (token == themeToken) releaseTheme(); });\n" +
      "                mp.setOnErrorListener((p, what, extra) -> { if (token == themeToken) releaseTheme(); return true; });\n" +
      "                mp.prepareAsync();\n" +
      "            } catch (Exception e) { releaseTheme(); }\n" +
      "        }\n" +
      "        private void fadeTheme(float target, boolean thenRelease) {\n" +
      "            if (themePlayer == null) return;\n" +
      "            final int token = themeToken;\n" +
      "            web.post(new Runnable() {\n" +
      "                @Override public void run() {\n" +
      "                    if (token != themeToken || themePlayer == null) return;\n" +
      "                    float step = target > themeVolume ? 0.02f : -0.03f, next = themeVolume + step;\n" +
      "                    boolean done = step > 0 ? next >= target : next <= target;\n" +
      "                    themeVolume = done ? target : next;\n" +
      "                    try { themePlayer.setVolume(themeVolume, themeVolume); } catch (Exception ignored) {}\n" +
      "                    if (!done) web.postDelayed(this, 100);\n" +
      "                    else if (thenRelease) releaseTheme();\n" +
      "                }\n" +
      "            });\n" +
      "        }\n" +
      "        private void releaseTheme() {\n" +
      "            themeToken++;\n" +
      "            if (themePlayer == null) return;\n" +
      "            try { themePlayer.release(); } catch (Exception ignored) {}\n" +
      "            themePlayer = null;\n" +
      "        }",
  ],
]);
// AV1 10-bit: the original only looked for it from Android 10 on, the Fire TV 4K Max runs
// Android 9 with a 10-bit AV1 decoder. The profile numbers are the same on Android 9.
await edit(java + "PlaybackCapabilities.java", [
  [
    'if (Build.VERSION.SDK_INT >= 29 && format[0].equals("av1") && p.profile == MediaCodecInfo.CodecProfileLevel.AV1ProfileMain10) bits = 10;',
    'if (format[0].equals("av1") && (p.profile == 0x2 || p.profile == 0x1000 || p.profile == 0x2000)) bits = 10;',
  ],
  [
    "                                if ((format[0].equals(\"h264\") || format[0].equals(\"hevc\")) && level == 0) continue;",
    "                                // A hardware AV1 decoder that lists no profiles handles Main 10 (all Fire TVs with AV1).\n" +
      "                                if (format[0].equals(\"av1\") && caps.profileLevels.length == 0) bits = 10;\n" +
      "                                if ((format[0].equals(\"h264\") || format[0].equals(\"hevc\")) && level == 0) continue;",
  ],
]);
await edit(java + "AppUpdater.java", [["repos/JoeKer1/Wholphin-webOS/releases", `repos/${REPO}/releases`]]);
await edit(java + "UpdateRelease.java", [
  ['"https://github.com/JoeKer1/Wholphin-webOS"', `"https://github.com/${REPO}"`],
  [
    '        if (!version.matches("[0-9]{1,2}\\\\.[0-9]{1,2}\\\\.[0-9]{1,4}")) return -1;\n' +
      '        String[] p = version.split("\\\\.");\n' +
      "        return Integer.parseInt(p[0]) * 1000000 + Integer.parseInt(p[1]) * 10000 + Integer.parseInt(p[2]);",
    '        java.util.regex.Matcher m = java.util.regex.Pattern.compile("[0-9]{1,2}\\\\.[0-9]{1,2}\\\\.[0-9]{1,4}\\\\.post([0-9]{12})").matcher(version);\n' +
      "        if (!m.matches()) return -1;\n" +
      "        String s = m.group(1);\n" +
      '        java.util.Calendar c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC"));\n' +
      "        c.clear();\n" +
      "        c.set(Integer.parseInt(s.substring(0, 4)), Integer.parseInt(s.substring(4, 6)) - 1, Integer.parseInt(s.substring(6, 8)),\n" +
      "            Integer.parseInt(s.substring(8, 10)), Integer.parseInt(s.substring(10, 12)));\n" +
      `        return (int) ((c.getTimeInMillis() - ${Date.UTC(2026, 0, 1)}L) / 60000L);`,
  ],
  ['String name = "ember-firetv-" + version + "-debug.apk";', 'String name = "wholphin-firetv-" + version + ".apk";'],
]);
console.log(`Wholphin Fire TV ${release} (${APP_ID}, code ${versionCode}) in ${path.relative(root, out)}`);

if (process.argv.includes("--package")) {
  const signed = !!process.env.WHOLPHIN_KEYSTORE,
    task = signed ? "assembleRelease" : "assembleDebug",
    gradlew = path.join(project, process.platform === "win32" ? "gradlew.bat" : "gradlew");
  if (process.platform !== "win32") await fs.chmod(gradlew, 0o755);
  if (!process.env.WHOLPHIN_FFMPEG_AAR)
    throw new Error(`WHOLPHIN_FFMPEG_AAR is missing: media3-ffmpeg-audio.aar of the release media3-ffmpeg-${FFMPEG_MEDIA3}`);
  const decoder = await fs.readFile(process.env.WHOLPHIN_FFMPEG_AAR);
  if (createHash("sha256").update(decoder).digest("hex") !== FFMPEG_SHA256) throw new Error("Unexpected SHA-256 of media3-ffmpeg-audio.aar");
  await fs.mkdir(path.join(project, "app/libs"), { recursive: true });
  await fs.writeFile(path.join(project, "app/libs/media3-ffmpeg-audio.aar"), decoder);
  const r = spawnSync(process.env.GRADLE || gradlew, ["-p", project, task, "--no-daemon"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (r.error) throw r.error;
  if (r.status !== 0) process.exit(r.status || 1);
  const kind = signed ? "release/app-release.apk" : "debug/app-debug.apk",
    apk = path.join(root, "dist", `wholphin-firetv-${release}${signed ? "" : "-debug"}.apk`);
  await fs.copyFile(path.join(project, "app/build/outputs/apk", kind), apk);
  console.log(`APK: ${path.relative(root, apk)}`);
}
