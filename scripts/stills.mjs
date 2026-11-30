// Draws chosen moments of a briefing at full size, to look at before any full render.
//   node scripts/stills.mjs scoop-hill 01@0.7 03@0.8 ...      (scene id @ fraction through the scene)
// Pages are served from this repo through Playwright's router, so no local web server is needed.
import { chromium } from "playwright";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".mp3": "audio/mpeg" };

export async function openPlayer({ brief, query = "" } = {}) {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => console.error("page error:", e.message));
  page.on("console", (m) => m.type() === "error" && console.error("console:", m.text()));
  await page.route("http://video.local/**", async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    try { route.fulfill({ body: await readFile(join(ROOT, path)), contentType: TYPES[extname(path)] || "application/octet-stream" }); }
    catch { route.fulfill({ status: 404, body: "" }); }
  });
  await page.goto(`http://video.local/player/index.html?b=${brief}&t=0${query}`);
  await page.waitForFunction(() => window.playerReady, null, { timeout: 60000 });
  return { browser, page };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [brief, ...moments] = process.argv.slice(2);
  const { browser, page } = await openPlayer({ brief, query: process.env.TILES ? "&tiles=1" : "" });
  const scenes = await page.evaluate(() => window.player.scenes);
  console.log(scenes.map((s) => `${s.id} ${s.title} ${s.dur.toFixed(1)}s`).join("\n"), `\ntotal ${(await page.evaluate(() => window.player.TOTAL)).toFixed(1)}s`);
  await mkdir(join(ROOT, "out/stills"), { recursive: true });
  for (const m of moments) {
    const [id, frac] = m.split("@");
    const s = scenes.find((x) => x.id === id);
    const t = s.start + s.dur * +(frac || 0.5);
    await page.evaluate((t) => window.player.render(t), t);
    const file = join(ROOT, `out/stills/${brief}-${id}-${Math.round(+(frac || 0.5) * 100)}.jpg`);
    await page.screenshot({ path: file, type: "jpeg", quality: 92 });
    console.log("wrote", file);
  }
  await browser.close();
}
