// Measures a voice's clips: length of each, and where the pauses are. The player uses the pauses to start each
// caption, card and label on the sentence it belongs to, instead of guessing from sentence length.
//   node scripts/timing.mjs scoop-hill hartley
// Clips live in briefings/<brief>/audio/<voice>/01.mp3 ... and the result goes to briefings/<brief>/timing-<voice>.json.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const [brief, voice] = process.argv.slice(2);
const scenes = JSON.parse(readFileSync(`briefings/${brief}/scenes.json`, "utf8")).scenes;
const out = { voice, measured: new Date().toISOString().slice(0, 10), scenes: {} };

for (const s of scenes) {
  const file = `briefings/${brief}/audio/${voice}/${s.id}.mp3`;
  if (!existsSync(file)) { console.log(`✗ ${file} missing`); process.exitCode = 1; continue; }
  const dur = +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString();
  // Pauses: stretches quieter than -45 dB for at least 0.22 s.
  const err = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "${file}" -af silencedetect=n=-45dB:d=0.22 -f null - 2>&1`]).toString();
  const starts = [...err.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
  const ends = [...err.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  const pauses = starts.map((a, i) => [+a.toFixed(3), +(ends[i] ?? dur).toFixed(3)]).filter(([a, b]) => a > 0.15 && b < dur - 0.15);
  out.scenes[s.id] = { dur: +dur.toFixed(3), pauses };
  console.log(`${s.id} ${dur.toFixed(2)} s, ${pauses.length} pauses`);
}
writeFileSync(`briefings/${brief}/timing-${voice}.json`, JSON.stringify(out, null, 1) + "\n");
const total = Object.values(out.scenes).reduce((a, s) => a + s.dur, 0);
console.log(`voice ${total.toFixed(1)} s`);
