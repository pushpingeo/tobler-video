// Cuts Tobler's reference layers down to what one briefing needs: the British Isles for the locator, and the
// coastline, rivers, lakes and towns within ~80 km of the site for context. Run once per run file.
//   node scripts/build-reference.mjs runs/scoop-hill.json ../pushpingeo/tobler
// The layers come from the Tobler repo (Natural Earth, public domain; ONS outlines, OGL v3). When Tobler takes
// this over it reads its own data/ref directly and this script goes.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [runPath, toblerDir = "../pushpingeo/tobler"] = process.argv.slice(2);
const run = JSON.parse(readFileSync(runPath, "utf8"));
const ref = (f) => JSON.parse(readFileSync(join(toblerDir, "data/ref", f), "utf8"));

// Site box from the site outline, then grown by about 80 km (degrees, display only).
const site = run.features.find((f) => f.properties.role === "site");
const pts = site.geometry.coordinates.flat(3).reduce((a, v, i, arr) => (i % 2 ? a : [...a, [v, arr[i + 1]]]), []);
const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
const box = [Math.min(...lons) - 1.3, Math.min(...lats) - 0.75, Math.max(...lons) + 1.3, Math.max(...lats) + 0.75];
const inBox = ([x, y], b = box) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
const touches = (g, b) => g && JSON.stringify(g.coordinates).match(/-?\d+\.?\d*,-?\d+\.?\d*/g).some((s) => inBox(s.split(",").map(Number), b));

const isles = [-11, 49.5, 2.2, 61];
const out = {
  isles: ref("countries.json").features.filter((f) => ["GBR", "IRL", "IMN"].includes(f.properties.iso)),
  nations: ref("uk-areas.json").features.filter((f) => f.properties.kind === "nation"),
  coast: ref("coastline.json").features.filter((f) => touches(f.geometry, box)),
  rivers: ref("rivers.json").features.filter((f) => touches(f.geometry, box)),
  lakes: ref("lakes.json").features.filter((f) => touches(f.geometry, box)),
  towns: (() => { const p = ref("places.json"); return p.rows.filter((r) => inBox([r[0], r[1]], box) || (r[6] <= 3 && inBox([r[0], r[1]], isles)))
    .map((r) => ({ lon: r[0], lat: r[1], name: r[2], pop: r[5], rank: r[6] })); })(),
  box,
  sources: "Natural Earth (public domain); ONS UK nations, Open Government Licence v3.0, contains OS data © Crown copyright 2025",
};
writeFileSync("player/data/reference.json", JSON.stringify(out));
console.log(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Array.isArray(v) ? v.length : v])));
