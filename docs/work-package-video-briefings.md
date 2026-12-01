# Work package: video briefings in Tobler

From the Tobler Lab demo `pushpingeo/tobler-video` (30 Nov – 1 Dec 2026), for the Tobler project to build in.
Written to be read cold by a fresh session that has Tobler's `CLAUDE.md` in front of it.

## The idea in one paragraph

After a screen has run, the person can watch a two-to-three-minute narrated briefing of it: a presenter (male or
female voice) walks through the site, what was found theme by theme, what wasn't checked and why, while the map moves
to each finding and cards with the figures come in on the sentence that names them. It reads the sealed run record
and nothing else. The report and the map series stay the deliverable; the video is a way into them, and the end card
points there with a QR code. The demo produced five versions of one real run (Scoop Hill, onshore wind, 30 Nov); the
Lily and Daniel videos on the demo's `renders` branch are the reference for look and pace.

## What exists in the demo, and where each part would live in Tobler

| Demo file | What it does | In Tobler (under the noun it belongs to) |
|---|---|---|
| `skills/video-briefing/SKILL.md` | How to turn a run into 7–10 scenes: shape, voice, what never to say | `skills/video-briefing/SKILL.md`. **Skills judge.** |
| `briefings/<run>/scenes.json` | The model's output: per scene, caption text, visual kind, flags shown, and `facts` each with a path into the record | Written per run by the model; kept with the run, like the report |
| `scripts/check-facts.mjs` | Every fact path resolves and matches; every number on a card and **every number spoken** matches a fact in its scene | `js/briefingcheck.js` + test. **Lesson 1**: a must-check is code |
| `briefings/lexicon.json` | How the voice says what captions write differently (SSSI → "triple S I"), with per-engine fixes | `catalogue/lexicon.json`. Data, not code |
| `scripts/timing.mjs` | Measures each clip's length and pauses (ffmpeg `silencedetect`) | `js/voicetiming.js` (Web Audio in the page, or the render job) |
| `player/` (`player.js` ~480 lines, CSS, HTML) | Time-driven page: `render(t)` draws the frame at *t*. Map (MapLibre + OpenFreeMap), panel cards, captions, chapters, leader-line labels, locator inset, end card | `video.html` + `js/videopage.js`, beside `series.html` / `js/seriespage.js` |
| `scripts/listen.py` | Whisper transcribes each clip; a wrong number stops the render; other word differences listed for a person | Render job only (Python) |
| `scripts/tts_kokoro.py` | Kokoro-82M voices `say.json`, one clip per scene | Render job, or the browser (see decision 2) |
| `scripts/film.mjs`, `.github/workflows/render.yml` | Films frames with Playwright, one MP4 per scene, joins, lays the voice on top | A render Action or worker (phase 3) |
| `scripts/test-order.mjs` | Plays every scene; fails if a card arrives before the one above it | `scripts/browser-video.mjs` with Tobler's faked routes |

Copied into the demo from Tobler and to be **imported, not copied back**: topic colours (`js/findings.js` TOPICS),
Public Sans, the logo and QR (`img/`), reference layers (`data/ref`), the share-link decoder (`js/share.js`).

## How it works (the parts that matter)

1. **Brief the model, not the record.** The full `tobler_run` is ~250 kB, mostly per-check detail. The demo sends a
   trimmed brief: site, headline counts, elevation, reach, each flag (id, theme, what, why, next step, nearest km,
   relevance, first three evidence items) and the data gaps. About 17,000 tokens; under the Worker's 120 kB body cap.
2. **The model writes scenes; it never writes a number it can't point at.** Each scene lists `facts` with a path
   (`tobler_run.flags[F-10].nearest_km`), the record's value and what the card shows. The check resolves every path.
   It also parses every number in the spoken text and requires it to match a fact in that scene: the value rounded
   as the card shows it; "about" within 5%; "under", "over", "nearly" true as said. One retry with the check's
   message if it fails; then fail visibly.
3. **Voice text is made in code** from captions plus the lexicon, so a pronunciation is fixed once for every run.
4. **Timing comes from the audio.** Each clip's pauses are matched to sentence ends; captions, cards, map labels and
   the big numbers start on the sentence that names them (whole-word match, cards never out of panel order).
5. **The page is a pure function of time.** No CSS transitions or map easing; `render(t)` sets camera, opacity and
   text for *t*. That is what lets one page play live and be filmed frame by frame.
6. **Labels** are placed once per scene by a small cost search (12 angles × 6 distances): never under the header,
   panel or captions; never hiding a point; leaders don't cross; outward from the site; balanced left/right.
7. **Listen before filming.** Whisper transcribes each clip; numbers are compared after normalising (number words to
   digits, "and a half", homophones like four/for, US spellings). A wrong number stops the render.

## Decisions for Rob before building

Tobler's `CLAUDE.md` asks for these first.

1. **Where it plays.** Recommended: **phase 1 plays live in the page** (`video.html?…#share-link`), no MP4 at all:
   the player already runs in a browser, and clips are small. MP4 export later, for download and LinkedIn.
2. **Which voice engine** (a new external service or dependency either way):
   - **Kokoro-82M** (Apache-2.0, open weights; British voices `bf_lily`, `bm_daniel` chosen by Rob 1 Dec). Free to
     run. Can run in the render job (Python, CPU, ~3 min for a briefing). In the browser via `kokoro-js` (ONNX,
     WebGPU/WASM) — **not tried in the demo**, and the ~80 MB model would have to be self-hosted (invariant 6: no CDN
     at run time), e.g. on `data.asktobler.com`.
   - **ElevenLabs** (Hartley voice in the demo). Better delivery, more voices, word timestamps through its API. About
     $0.18 per voice per briefing; the free plan is non-commercial with attribution, so a paid plan before customers.
     The key would live in the Worker (a `worker/` change: ask first).
3. **Invariant 10 and the video's map.** The video shows no coordinates and draws in Web Mercator like the workspace
   map. Is the video a "display" (like the workspace) or an "output" (like report maps, which project through
   `projectorFor`)? The demo assumed display. Needs Rob's call before it's built either way.
4. **Units.** The record is metric and the model never converts. For a person in imperial units, code must put the
   converted display values (`js/units.js`) into the brief, and the spoken-number check must test against those.
   Not needed for a UK-only first release, but decide before it ships to US users.
5. **Model.** The demo script was written by Opus. Estimate per briefing: Haiku 5.5 about $0.005, Sonnet 5.5 about
   $0.11 (17k in, ~3k out, thinking off). Invariant 8 says one model setting; a second model for writing would bend
   it. Recommended: Haiku with the skill and the check, judge on a few runs, and only then ask about Sonnet.

## Phases

**Phase 1: script and live playback (no new service).**
- Port the skill; add `js/briefingcheck.js` (facts + spoken numbers) with tests built from the demo's cases (the
  three loose roundings it caught: "about thirty" for 32.5 km, "a kilometre and a half" for 1.59 km, "twelve" for
  12.55 km must all fail; "under a hundred metres" for 86 m and "nearly thirteen" for 12.55 must pass).
- Brief builder in code; one no-tools call through the Worker with thinking off (lesson 11), handling a reply with no
  text and `stop_reason: "max_tokens"`.
- `video.html` + `js/videopage.js` from the demo player, importing Tobler's colours, fonts, reference layers and the
  share link. Captions on by default (most people watch muted). Without audio, scene lengths come from the words.
- A "Watch the briefing" button on the report.
- Browser check: every scene renders, cards in order, labels inside the map area, on a phone.

**Phase 2: voice.** After decision 2. Clips per scene from `say` text; timing from the clips; lexicon with per-engine
fixes; male/female choice. If Kokoro, the listening check runs where the clips are made.

**Phase 3: MP4 export.** Render job (the demo's Action takes ~25 min on a free runner for 2:40 at 1080p30; most of it
is software WebGL). Store where Rob decides; link from the report.

## Acceptance

- Every fact on screen and every number spoken traces to the run record, enforced by tests, not review.
- No coordinate reaches the model (invariant 3); the page loads only vendored files (6); one model setting (8).
- Cards arrive in panel order; captions match what's being said within a sentence; labels never cover the panel,
  header, captions or a point.
- Not-checked items always get their own scene and are never described as "none found" (invariant 4).
- Works in a background tab and on a phone (lessons from demo 1).

## Known issues from the demo

- **Pronunciation in Kokoro**, flagged by the listening check on Lily and Daniel: "Castle Loch" said like "lock"; "AI"
  spelled as sounds came back as "II"; Dryfe, Murthar and Poldean slightly off. Needs a listen and lexicon lines.
  SSSI as "triple ess eye" came through correctly.
- **Pauses, not words, set the timing.** Good to a sentence. Word timestamps (ElevenLabs API, or forced alignment)
  would let a feature light up the moment its name is said.
- **The site scene has no terrain**; a hillshade would help upland sites.
- **Caption timing** within long sentences is proportional, so a two-line caption can hang a moment.
- **Rendering speed**: software WebGL is the cost. A GPU runner or a lighter map draw for filming would cut it.

## Pointers

- Demo repo: `pushpingeo/tobler-video` (main for code; `renders` for videos, clips, timing and listening reports).
- The run used: share link of R1, Scoop Hill, 30 Nov 2026 (`runs/scoop-hill.json`, decoded with Tobler's
  `js/share.js`).
- Reference videos: `renders:videos/scoop-hill-kokoro-bf_lily.mp4`, `…-kokoro-bm_daniel.mp4`.
