---
name: video-briefing
description: Turn one Tobler run record into a short narrated video briefing - a scene script and a visual plan - that a person can watch in two minutes. Use after a screen has run, when someone asks for a video, briefing or explainer of the results.
---

# Video briefing

A briefing is a spoken walk through one sealed run. It never re-runs anything, never adds a finding the run doesn't
hold and never rates severity. It tells a busy person what was found, what wasn't checked and what to do next, in
the time it takes to make a coffee.

## Output

`scenes.json` with 7 to 10 scenes. Each scene has:

- `text`: the caption, as it should read.
- Write numbers in words in `text` ("twelve kilometres"); the cards show the figures. Don't spell for speech:
  code makes what the voice reads from `text` with `briefings/lexicon.json` (SSSI → "triple S I"). If a voice
  mispronounces something, add a line to the lexicon, not to the script. `say_override` is for the rare scene that
  needs different words spoken.
- `visual.kind`: `title`, `map`, `stats`, `gaps` or `end`. Map scenes name the flags they show (`flags: ["F-01"]`)
  or `focus: "site"`.
- `facts`: every figure or name the scene says or shows, each with `from` (a path into the record, e.g.
  `tobler_run.flags[F-10].nearest_km`), `value` (exactly as the record has it) and `shown` (as the card shows it).
  `scripts/check-facts.mjs` resolves every path and fails if anything doesn't match. If you can't point at it, don't
  say it.

## Shape

1. Intro: site name, what's proposed, where. One line on where the data comes from.
2. The site: size, height range, how the boundary arrived, nearest town.
3. At a glance: checks run, flags, how many on site and nearby, how many not checked.
4. One scene per theme with flags, in the run's order, strongest first. Name the nearest feature and its distance.
   Group small themes. Skip a theme rather than rush it.
5. Gaps: the not-checked items that could change the picture, and why each wasn't checked. Always included, never
   last-but-hidden.
6. Close: desk screen, not a survey; "not checked" isn't "nothing there"; where the full report is; that AI made it.

## Voice

About 130 to 150 words a minute; 300 to 360 words for a two-minute briefing. Short sentences. Plain words a planning
officer would use. One light human touch is fine ("geese don't read maps"); jokes about people, risk or the client
are not. No "key takeaway", no "let's dive in", no superlatives. Say "Tobler found" or "the screen shows", never "I
believe". Distances rounded the way a person would say them ("a kilometre and a half", "under a hundred metres");
the card shows the exact figure.

## What not to do

- Don't call anything high, medium or low risk. The run doesn't, so the video doesn't.
- Don't say "no X nearby" for a check that wasn't run. Say it wasn't checked, and why.
- Don't name a place, designation or company that isn't in the record.
