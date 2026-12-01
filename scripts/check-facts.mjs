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

// ---- Spoken numbers ----------------------------------------------------------------------------------------------
// Every number the voice says must match a fact in the same scene: the value rounded to a whole number or to one
// decimal (as the card shows it), in kilometres or metres. "About", "around" allow 5%; "under", "over", "nearly",
// "more than" must be true as said. Counting words "one" and "two" without a unit are left alone.
const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
export function spokenNumbers(text) {
  const words = text.toLowerCase()
    .replace(/\ba (kilometre|metre|mile)s? and a half\b/g, "1.5 $1s").replace(/\bhalf a (kilometre|metre)\b/g, "0.5 $1s")
    .replace(/\ba (hundred|thousand)\b/g, "one $1").replace(/\ba (kilometre|metre)\b/g, "1 $1s")
    .replace(/[^a-z0-9.\s-]/g, " ").replace(/\.(?!\d)/g, " ").replace(/-/g, " ").split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!(w in UNITS || w in TENS || /^\d+(\.\d+)?$/.test(w))) continue;
    let j = i, val = 0, cur = 0, seen = false;
    const take = () => { const x = words[j]; if (x in UNITS) { cur += UNITS[x]; return true; } if (x in TENS) { cur += TENS[x]; return true; }
      if (x === "hundred") { cur = (cur || 1) * 100; return true; } if (x === "thousand") { val += (cur || 1) * 1000; cur = 0; return true; }
if (x === "and" && seen && (words[j + 1] in UNITS || words[j + 1] in TENS)) return true;
      if (/^\d+(\.\d+)?$/.test(x)) { cur += +x; return true; } return false; };
    while (j < words.length && take()) { seen = true; j++; }
    let num = val + cur;
    if (words[j] === "point" && words[j + 1] in UNITS) { num += UNITS[words[j + 1]] / 10; j += 2; }
    if (words[j] === "and" && words[j + 1] === "a" && words[j + 2] === "half") { num += 0.5; j += 3; }
    const unit = /^(kilomet|km)/.test(words[j] || "") ? "km" : /^(metre|meter|m$)/.test(words[j] || "") ? "m" : /^square/.test(words[j] || "") ? "km2" : "";
    const before = words.slice(Math.max(0, i - 2), i).join(" ");
    const qual = /(just )?under|less than|below/.test(before) ? "under" : /over|more than|above/.test(before) ? "over" : /nearly|almost/.test(before) ? "nearly" : /about|around|roughly|some/.test(before) ? "about" : "";
    out.push({ num, unit, qual, said: words.slice(Math.max(0, i - 2), j + 1).join(" ") });
    i = j - 1;
  }
  return out;
}
function factNumbers(s) {
  const vals = [];
  for (const f of s.facts || []) for (const v of [f.value, ...(f.also || []).map((a) => a.value)]) {
    if (typeof v === "number") vals.push(v); else for (const m of String(v).matchAll(/\d+(\.\d+)?/g)) vals.push(+m[0]);
  }
  return vals.flatMap((v) => [v, v * 1000]);
}
const fits = (n, q, v) => q === "under" ? n > v : q === "over" ? n < v : q === "nearly" ? n > v && n - v < Math.max(1, 0.1 * n)
  : q === "about" ? Math.abs(n - v) <= 0.05 * v + 1e-9 : Math.abs(Math.round(v) - n) < 1e-9 || Math.abs(+v.toFixed(1) - n) < 1e-9 || n % 1 === 0.5 && Math.abs(v - n) <= 0.05;
let numBad = 0, numN = 0;
for (const s of brief.scenes) {
  const vals = factNumbers(s);
  for (const x of spokenNumbers(s.text)) {
    if (!x.unit && x.num <= 2 && !x.qual) continue;
    numN++;
    if (!vals.some((v) => fits(x.num, x.qual, v))) { numBad++; console.log(`✗ scene ${s.id} says "${x.said}" (${x.qual ? x.qual + " " : ""}${x.num}); no fact in the scene fits`); }
  }
}
console.log(`${numN - numBad}/${numN} spoken numbers match a fact`);
bad += numBad;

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
