// Films a briefing into an MP4: draws every frame with the player, encodes one file per scene, joins them, and lays
// the voice clips on top at each scene's start.
//   node scripts/film.mjs scoop-hill hartley            (TILES=1 for the basemap; ONLY=04 to film one scene)
import { spawn, execFileSync } from "node:child_process";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openPlayer } from "./stills.mjs";

const [brief, voice] = process.argv.slice(2);
const FPS = 30;
const ROOT = new URL("..", import.meta.url).pathname;
const dir = join(ROOT, "out/film", `${brief}-${voice}`);
await mkdir(dir, { recursive: true });

const { browser, page } = await openPlayer({ brief, query: `&voice=${voice}${process.env.TILES ? "&tiles=1" : ""}` });
const { scenes, LEAD } = await page.evaluate(() => ({ scenes: window.player.scenes, LEAD: window.player.LEAD }));

// Same size, rate and encoder for every scene so they join without re-encoding.
const ENC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(FPS)];

for (const s of scenes) {
  if (process.env.ONLY && process.env.ONLY !== s.id) continue;
  const frames = Math.round(s.dur * FPS);
  const tmp = join(dir, `${s.id}.part.mp4`);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", ...ENC, tmp], { stdio: ["pipe", "inherit", "inherit"] });
  const t0 = Date.now();
  for (let f = 0; f < frames; f++) {
    await page.evaluate((t) => window.player.render(t), s.start + f / FPS);
    const jpg = await page.screenshot({ type: "jpeg", quality: 92 });
    if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once("drain", r));
  }
  ff.stdin.end();
  const code = await new Promise((r) => ff.on("close", r));
  if (code !== 0) throw new Error(`ffmpeg failed on scene ${s.id}`);
  await rename(tmp, join(dir, `${s.id}.mp4`)); // a stopped render never leaves a short file under the real name
  console.log(`${s.id} ${s.title}: ${frames} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
await browser.close();
if (process.env.ONLY) process.exit(0);

// Join the scenes, then add the voice: each clip delayed to its scene start plus the lead-in.
await writeFile(join(dir, "list.txt"), scenes.map((s) => `file '${s.id}.mp4'`).join("\n"));
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "list.txt"), "-c", "copy", join(dir, "video.mp4")]);
const clips = scenes.map((s) => join(ROOT, `briefings/${brief}/audio/${voice}/${s.id}.mp3`));
const delays = scenes.map((s, i) => `[${i + 1}:a]adelay=${Math.round((s.start + LEAD) * 1000)}:all=1[a${i}]`).join(";");
const mix = `${delays};${scenes.map((_, i) => `[a${i}]`).join("")}amix=inputs=${scenes.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,apad[aout]`;
const out = join(ROOT, `out/${brief}-${voice}.mp4`);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", join(dir, "video.mp4"), ...clips.flatMap((c) => ["-i", c]),
  "-filter_complex", mix, "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-shortest", "-movflags", "+faststart", out]);
console.log("wrote", out);
