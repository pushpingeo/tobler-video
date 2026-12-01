// Every fact a scene shows or says must point at the run record and match it. This is the video's version of
// Tobler's rule that the model never invents a figure: the script is written by a model, so code checks it.
//   node scripts/check-facts.mjs briefings/scoop-hill/scenes.json
import { readFileSync, writeFileSync } from "node:fs";

const brief = JSON.parse(readFileSync(process.argv[2], "utf8"));
const record = JSON.parse(readFileSync(brief.run, "utf8"));

// Paths like tobler_run.flags[F-01].nearest_km or features[E79].distance_km: [id] picks by id or fid.
export function resolve(rec, path) {
  let cur = rec;
  for (const part of path.match(/[^.[\]]+|\[[^\]]+\]/g)) {
    if (cur == null) return undefined;
    if (part.startsWith("[")) {
      const key = part.slice(1, -1);
      cur = /^\d+$/.test(key) ? cur[+key] : cur.find((x) => x.id === key || x.properties?.fid === key);
      if (cur?.properties && !cur.id) cur = cur.properties;
    } else cur = cur[part];
  }
  return cur;
}

// What the voice reads is made from the caption text plus the lexicon, so a pronunciation is fixed once, not
// hand-spelled in every script. Scenes may still give their own "say" for anything else (a pause, a rewording).
const lexicon = JSON.parse(readFileSync(new URL("../briefings/lexicon.json", import.meta.url), "utf8"));
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const spoken = (text) => Object.entries(lexicon).filter(([k]) => !k.startsWith("_"))
  .sort((a, b) => b[0].length - a[0].length)
  .reduce((t, [k, v]) => t.replace(new RegExp(`(?<![\\w'])${esc(k)}(?![\\w'])`, "g"), v), text);
for (const s of brief.scenes) s.say = spoken(s.say_override ?? s.text);

let bad = 0, n = 0;
for (const s of brief.scenes) {
  for (const f of s.facts || []) {
    n++;
    for (const a of f.also || []) { const g = resolve(record, a.from); if (g !== a.value) { bad++; console.log(`✗ scene ${s.id} ${f.label}: ${a.from} is ${g}, script says ${a.value}`); } }
    const got = resolve(record, f.from);
    const ok = typeof f.value === "number" ? Math.abs(got - f.value) < 1e-9
      : typeof got === "string" && got.includes(f.value);
    // A number on screen must be the record's number, rounded: 12.55 may show as 12.6 or 13, never 14.
    const shownNums = typeof f.value === "number" ? (String(f.shown ?? "").match(/\d+(\.\d+)?/g) || []).map(Number) : [];
    const vals = [f.value, ...(f.also || []).map((a) => a.value)];
    const roundsOk = shownNums.every((x) => vals.some((v) => [0, 1, 2, 3].some((d) => Math.abs(+v.toFixed(d) - x) < 1e-9 || Math.abs(v * 1000 - x) < 1))
      || /km²|²/.test(f.shown) && x === 2);
    if (!roundsOk) { bad++; console.log(`✗ scene ${s.id} ${f.label}: shows ${f.shown}, record has ${f.value}`); continue; }
    if (!ok) { bad++; console.log(`✗ scene ${s.id} ${f.label}: ${f.from} is ${JSON.stringify(got)?.slice(0, 80)}, script says ${JSON.stringify(f.value)}`); }
  }
}
console.log(`${n - bad}/${n} facts match the run record`);

// The text to paste into ElevenLabs, one block per scene.
const words = brief.scenes.reduce((a, s) => a + s.say.split(/\s+/).length, 0);
const chars = brief.scenes.reduce((a, s) => a + s.say.length, 0);
writeFileSync(process.argv[2].replace("scenes.json", "script.txt"),
  `${brief.briefing}: ${brief.scenes.length} scenes, ${words} words, ${chars} characters (about ${Math.round(words / 2.5)} s at 150 words a minute)\n` +
  `Generate one MP3 per scene with the same voice and settings, named 01.mp3, 02.mp3 ...\n\n` +
  brief.scenes.map((s) => `--- ${s.id}.mp3  (${s.title}) ---\n${s.say}\n`).join("\n"));
// The same text as JSON, for engines driven by a script rather than by hand (scripts/tts_kokoro.py).
writeFileSync(process.argv[2].replace("scenes.json", "say.json"), JSON.stringify(Object.fromEntries(brief.scenes.map((s) => [s.id, s.say])), null, 1) + "\n");
console.log(`${words} words, ${chars} characters`);
process.exit(bad ? 1 : 0);
