# Work package: video briefings in Tobler

From the Tobler Lab demo `pushpingeo/tobler-video` (30 Nov – 2 Dec 2026), for the Tobler project to build in.
Written to be read cold by a fresh session that has Tobler's `CLAUDE.md` in front of it.

## The idea in one paragraph

After a screen has run, the person can watch a two-to-three-minute narrated briefing of it: a presenter (male or
female voice) walks through the site, what was found theme by theme, what wasn't checked and why, while the map moves
to each finding and cards with the figures come in on the sentence that names them. It reads the sealed run record
and nothing else. The report and the map series stay the deliverable; the video is a way into them, and the end card
points there with a QR code. The demo produced five versions of one real run (Scoop Hill, onshore wind, 30 Nov); the
Lily and Daniel videos on the demo's `renders` branch, with stings, are the reference for look, sound and pace.

## What exists in the demo, and where each part would live in Tobler

| Demo file | What it does | In Tobler (under the noun it belongs to) |
|---|---|---|
| `skills/video-briefing/SKILL.md` | How to turn a run into 7–10 scenes: shape, voice, what never to say | `skills/video-briefing/SKILL.md`. **Skills judge.** |
| `briefings/<run>/scenes.json` | The model's output: per scene, caption text, visual kind, flags shown, and `facts` each with a path into the record | Written per run by the model; kept with the run, like the report |
| `scripts/check-facts.mjs` | Every fact path resolves and matches; every number on a card and **every number spoken** matches a fact in its scene | `js/briefingcheck.js` + test. **Lesson 1**: a must-check is code |
| `briefings/lexicon.json` | How the voice says what captions write differently (SSSI → "triple S I"), with per-engine fixes | `catalogue/lexicon.json`. Data, not code |
| `scripts/timing.mjs` | Measures each clip's length and pauses (ffmpeg `silencedetect`) | `js/voicetiming.js` (Web Audio in the page, or the render job) |
| `player/` (`player.js` ~420 lines, CSS, HTML) | Time-driven page: `render(t)` draws the frame at *t*. Map (MapLibre + OpenFreeMap), panel cards, captions, chapters, leader-line labels, locator inset, end card | `video.html` + `js/videopage.js`, beside `series.html` / `js/seriespage.js` |
| `scripts/listen.py` | Whisper transcribes each clip; a wrong number stops the render; other word differences listed for a person | Render job only (Python) |
| `scripts/tts_kokoro.py` | Kokoro-82M voices `say.json`, one clip per scene | Render job, or the browser (see decision 2) |
| `scripts/film.mjs`, `.github/workflows/render.yml` | Films frames with Playwright, one MP4 per scene, joins, lays the voice on top | A render Action or worker (phase 3) |
| `scripts/test-order.mjs` | Plays every scene; fails if a card arrives before the one above it | `scripts/browser-video.mjs` with Tobler's faked routes |
| `scripts/sting.py`, `audio/sting-open.wav`, `audio/sting-close.wav` | The opening and closing **stings**: two short original sounds, synthesised in code (no licence to track) | Copy the two WAVs into `audio/` (or `img/`'s sibling); the script stays in the demo |
| `scripts/say_test.py`, `tests/say-lines.txt` | Kokoro reads alternative spellings of a word side by side, for a person to choose by ear | Keep for tuning the lexicon |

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
7. **Stings.** The opening sting plays under the title card and has ended before the first line (the first scene
   waits 2.2 s); the closing one starts 0.5 s after the last line, over the end card (the last scene holds 4.5 s).
   Mixed a little under the voice, then the whole track is levelled to -16 LUFS. They replace a spoken "Hello",
   which Kokoro voiced weakly.
8. **Credits.** The end card names the script as AI-written and lists map data. A voice is credited only where its
   licence asks (ElevenLabs free plan); Kokoro is Apache-2.0, so none.
9. **Listen before filming.** Whisper transcribes each clip; numbers are compared after normalising (number words to
   digits, "and a half", homophones like four/for, US spellings). A wrong number stops the render.

## Decisions (Rob, 2 Dec 2026)

1. **How a person gets it: watch now; email for a file.** "Watch the briefing" plays straight away in the page. The
   player is a web page, so nothing needs rendering to watch it; it needs only the script (one model call, about
   10–20 s) and the voice clips. "Download" or "Share as video" asks for an email address and starts an MP4 render
   (about 25 min on a free runner); a link is emailed when it's done. Sending email is a new external service:
   ask Rob which.
2. **Voice: Kokoro-82M** (Apache-2.0, open weights), two British voices so the person can choose a presenter:
   **Lily** (`bf_lily`, female) and **Daniel** (`bm_daniel`, male). No ElevenLabs. Where Kokoro runs is the open
   question for phase 2:
   - *In the browser* via `kokoro-js` (ONNX on WebGPU, WASM fallback). Fits "watch now", no server. The ~80 MB model
     must be self-hosted (invariant 6: no CDN at run time), e.g. on `data.asktobler.com`, and cached after the first
     use. Speed on an ordinary laptop is **not measured**; scene 1 can start playing as soon as its clip is ready
     while the rest are made.
   - *On a server* (Python, CPU): about 3 minutes for a briefing on a GitHub runner; fine for the emailed MP4, too
     slow to wait for in the page unless streamed scene by scene.
   Recommended: try the browser first; keep the server path for the MP4.
3. **Invariant 10: the video map is display, not an output.** Rob's ruling: a map in a narrated video isn't a map
   sheet; it shows no coordinates, no grid and no scale, and is drawn in Web Mercator like the workspace map. Log
   this in `docs/decisions.md` when the work starts, and keep it true: if a coordinate, grid, tick or scale bar ever
   appears in the video, it must go through `projectorFor` like any other output.
4. **Units follow the person's setting when they ask for the video.** This fits the existing rules rather than
   bending them, as long as **code converts and the model doesn't**: the brief carries display values already
   converted by `js/units.js` (e.g. miles and feet), the model writes those numbers in words, and the spoken-number
   check tests against the converted values. The lexicon gets unit lines (mi → miles, ft → feet). Run once in each
   unit system before shipping.
5. **Model: Haiku 5.5, the app's one model setting** (invariant 8), with thinking off for this call (a no-tools
   writing job; lesson 11). The Scoop Hill reference script was written by Claude Opus 5.5 in the demo chat, not
   through Tobler, so Haiku has to earn it: write briefings for three runs (Scoop Hill and two others), pass the
   fact and spoken-number checks, and have Rob compare them with the Opus script. Why Haiku first: the skill gives
   the structure and code checks every number, so a weaker writer risks flatter wording, not wrong facts; a second
   model would bend invariant 8. If the wording falls short, ask Rob about Sonnet 5.5 (about 11p a briefing against
   half a penny).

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

**Phase 2: voice and stings.** Kokoro clips per scene from `say` text (Lily or Daniel, the person's choice); timing
from the clips; the lexicon with Kokoro's fixes; the two stings. In the page, Web Audio plays each clip at its scene
start plus lead and the stings at the start and end; timing can be measured from the decoded clips in the page.

**Phase 3: MP4 by email.** Email address asked when the person wants a file to keep or share. Render job (the demo's
Action takes ~25 min on a free runner for 2:45 at 1080p30; most of it software WebGL), with the listening check
before filming. Store where Rob decides; email the link. Email service: ask Rob.

## Acceptance

- Every fact on screen and every number spoken traces to the run record, enforced by tests, not review.
- No coordinate reaches the model (invariant 3); the page loads only vendored files (6); one model setting (8).
- Cards arrive in panel order; captions match what's being said within a sentence; labels never cover the panel,
  header, captions or a point.
- Not-checked items always get their own scene and are never described as "none found" (invariant 4).
- Works in a background tab and on a phone (lessons from demo 1).

## Known issues from the demo

- **Pronunciation in Kokoro, settled by ear (Rob, 2 Dec, both voices):** "AI" spelled "ay eye" was wrong; Kokoro's
  phoneme syntax `[AI](/ˌAˈI/)` is right (so were "A.I." and "artificial intelligence", but the full stops in "A.I."
  would break a sentence). Castle Loch, Dryfe, Murthar and Poldean are fine as written; the listening check's
  "lock" was Whisper, not the voice. SSSI as "triple ess eye" is right. New words go through `scripts/say_test.py`
  before they go in the lexicon.
- **Stings** are a first attempt; Rob liked them in the Lily and Daniel videos. Their level against the voice may want
  a few dB less.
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
