# Tobler video briefings

A two-minute narrated video of a Tobler screen, made from the run record. The report and the map series stay the
deliverable; this shows what happens when the same run can also be watched.

First briefing: **Scoop Hill** (onshore wind, south of Scotland), from a share link of run R1, 30 Nov 2026.

## How it works

```
run record ──► script + visual plan ──► fact check ──► voice ──► player ──► filmed frames ──► MP4
 (tobler_run)   (scenes.json, by Claude   (code)       (ElevenLabs,  (HTML + MapLibre,   (Playwright,
                 following the skill)                   one clip      time-driven)        ffmpeg)
                                                        per scene)
```

- **Runs are sealed.** The video reads the same `tobler_run` record the report reads (`runs/scoop-hill.json`,
  decoded from the share link with Tobler's `js/share.js`). Nothing is fetched or re-run.
- **The model writes, code checks.** Claude writes `scenes.json` following `skills/video-briefing/SKILL.md`. Every
  figure or name a scene says or shows carries a path into the record, and `scripts/check-facts.mjs` fails if one
  doesn't resolve or doesn't match. The model never touches geometry; the player draws it from the record.
- **Everything is a function of time.** `player/player.js` draws the frame at *t* seconds, so the same page plays
  in a browser and is filmed frame by frame. Scene lengths come from the voice clips (`timing.json`), so cards and
  maps change when the sentence about them starts.
- **Same look as Tobler.** Topic colours from `js/findings.js`, red for the site alone, Public Sans, the report's
  ink and paper.

## Run it

```
npm ci
node scripts/check-facts.mjs briefings/scoop-hill/scenes.json   # also writes script.txt for the voice
node scripts/stills.mjs scoop-hill 02@0.8 04@0.85               # full-size frames in out/stills
```

The workspace that builds this can't reach the basemap, so stills there show data only. The `stills` workflow
draws them with the OpenFreeMap basemap.

## Checks

- `scripts/check-facts.mjs`: every figure on a card and every number the voice says must match the run record.
  "About" allows 5%; "under", "over" and "nearly" must be true; otherwise the spoken number is the record's,
  rounded the way the card shows it.
- `scripts/listen.py` (in the render workflow): transcribes each clip with Whisper before filming. A wrong number
  stops the render; other word differences, such as a misread acronym, go in `listen-<voice>.md` for a person.
- `briefings/lexicon.json`: how the voice says things the captions write differently (SSSI → "triple S I"), with
  per-engine fixes under `_engines`.

## Voice (for now)

ElevenLabs free tier, by hand: paste each block of `script.txt` into Text to Speech, same voice and settings, and
save `01.mp3` … `09.mp3` into `briefings/<name>/audio/<voice>/`. Free-tier audio is for non-commercial use and must
credit ElevenLabs, which the end card does. A paid plan is needed before customers see it.

## Handing over to Tobler

What moves, and where it would go:

| Here | In Tobler |
|---|---|
| `skills/video-briefing/SKILL.md` | `skills/video-briefing/` beside the other skills |
| `scripts/check-facts.mjs` | a check in the run, like the report's own tests |
| `player/` | a page like `series.html`, reading the run from the share link |
| colours, fonts, reference layers | already Tobler's: import `js/findings.js` and `data/ref` instead of copies |
| copy-and-paste voice | an API call from the Worker, one clip per scene, with timestamps |
| Playwright filming | a GitHub Action or a render worker; the page doesn't change |

Things that would need Rob's say-so in Tobler: a new external service (ElevenLabs), and where rendered videos are
stored.
