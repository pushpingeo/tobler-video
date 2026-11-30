// The briefing player. Everything on screen is a function of time: render(t) draws the frame at t seconds, so the
// same page plays in a browser and is filmed frame by frame for the MP4 (scripts/film.mjs). Nothing animates on
// its own clock; CSS transitions and MapLibre's camera easing are not used.
//
// Inputs: a run record (what Tobler found) and a briefing (scenes.json: what to say and show). Optional: timing.json
// with the length of each scene's audio. Without it, scene lengths are estimated from the words.

const P = new URLSearchParams(location.search);
const BRIEF = P.get("b") || "scoop-hill";
const TILES = P.get("tiles") === "1"; // OpenFreeMap basemap; the workspace can't reach it, GitHub Actions can
const CAPTIONS = P.get("captions") !== "0";

// Topic colours from Tobler (js/findings.js). Red is the site's alone.
const GREEN = "#008300", BLUE = "#2a78d6", OCHRE = "#c98500", YELLOW = "#d4b000", MAGENTA = "#d55181", VIOLET = "#6250d6", GREY = "#5f6b73";
const TOPIC = { biodiversity: ["Biodiversity", GREEN], "landscape-visual": ["Landscape and visual", GREEN], water: ["Water", BLUE],
  "ground-soil": ["Ground and soil", OCHRE], "land-use": ["Land use", OCHRE], hazards: ["Hazards", YELLOW], heritage: ["Heritage", MAGENTA],
  "community-health": ["Community and health", VIOLET], "material-assets": ["Infrastructure", GREY] };
const SITE = "#d1352a";

const $ = (s) => document.querySelector(s);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const ramp = (t, start, len) => ease(clamp((t - start) / len));
const get = async (u) => (await fetch(u)).json();

const brief = await get(`../briefings/${BRIEF}/scenes.json`);
const record = await get(`../${brief.run}`);
const ref = await get("data/reference.json");
const timing = await fetch(`../briefings/${BRIEF}/timing.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
const run = record.tobler_run;
const flagById = Object.fromEntries(run.flags.map((f) => [f.id, f]));
const featById = Object.fromEntries(record.features.filter((f) => f.properties.fid).map((f) => [f.properties.fid, f]));
const site = record.features.find((f) => f.properties.role === "site");

// ---- Scene timeline --------------------------------------------------------------------------------------------
const LEAD = 0.6, TAIL = 0.9; // silence before and after each scene's voice
let at = 0;
const scenes = brief.scenes.map((s, i) => {
  const voice = timing?.[s.id] ?? s.text.split(/\s+/).length / 2.45;
  const sc = { ...s, i, start: at, voice, dur: LEAD + voice + TAIL };
  at += sc.dur;
  return sc;
});
export const TOTAL = at;

// ---- Geometry helpers (display only; the record is WGS84) -------------------------------------------------------
const coordsOf = (g) => (g.type === "Point" ? [g.coordinates] : g.coordinates.flat(g.type === "LineString" ? 0 : g.type === "MultiPolygon" ? 2 : 1));
function bboxOf(feats) {
  let b = [180, 90, -180, -90];
  for (const f of feats) for (const [x, y] of coordsOf(f.geometry)) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
  return b;
}
const siteBox = bboxOf([site]);
const siteMid = [(siteBox[0] + siteBox[2]) / 2, (siteBox[1] + siteBox[3]) / 2];
const d2 = (a, b) => (a[0] - b[0]) ** 2 * Math.cos((siteMid[1] * Math.PI) / 180) ** 2 + (a[1] - b[1]) ** 2;
// Where to pin a label: the vertex nearest the site's middle, so it sits on the edge or stretch that matters.
function anchorOf(f) {
  const g = f.geometry;
  if (g.type === "Point") return g.coordinates;
  const cs = coordsOf(g);
  return cs.reduce((best, c) => (d2(c, siteMid) < d2(best, siteMid) ? c : best), cs[0]);
}

// Scheduled monument names read "Laverhay Cottage, enclosure 480m NNE of"; say it the way a person would.
const plainName = (n) => n.replace(/^\d+\.\s*/, "").replace(/-\s+/, "–").replace(/^(.+?), (.+?) \d+m [NSEW]+ of.*$/, (_, place, what) => `${what[0].toUpperCase()}${what.slice(1)} near ${place}`);

// ---- What each scene shows --------------------------------------------------------------------------------------
function plan(s) {
  const v = s.visual;
  const flags = (v.flags || []).map((id) => flagById[id]);
  const fids = flags.flatMap((f) => f.fids || []);
  const feats = fids.map((id) => featById[id]).filter(Boolean);
  // Label the nearest one or two pieces of evidence per flag.
  // Label the nearest piece of evidence per flag (water: up to three named burns). Catalogue-style names
  // ("Ancient Woodland Inventory, Scotland (NatureScot)") give way to the flag's own short name.
  const seen = new Set();
  const labels = flags.flatMap((f) => (f.evidence || []).filter((e) => e.fid && featById[e.fid]).sort((a, b) => a.distance_km - b.distance_km)
    .filter((e) => f.theme !== "water" || featById[e.fid].geometry.type.includes("Line")).slice(0, f.theme === "water" ? 3 : 1)
    .map((e) => ({ fid: e.fid, name: /\(|Inventory|^Water body$|^Homes/.test(e.name) ? (f.label_short || f.what.split(" (")[0]) : plainName(e.name), sub: e.band,
      c: (TOPIC[f.theme] || TOPIC["material-assets"])[1] })))
    .filter((l) => !seen.has(l.name) && seen.add(l.name));
  // Frame the site and the labelled points (the near edge of each area), not whole features: a river SAC can
  // stretch across half the Borders.
  const anchors = labels.map((l) => ({ geometry: { type: "Point", coordinates: anchorOf(featById[l.fid]) } }));
  const box = bboxOf([site, ...anchors]);
  const theme = flags[0]?.theme;
  return { flags, fids: new Set(fids), feats, labels, box, theme,
    wide: ["title", "stats", "end"].includes(v.kind),
    camera: v.map === "locator" ? { box: [-7.5, 53.6, 0.5, 58.6] } : v.kind === "stats" || v.kind === "end" ? { box: [siteBox[0] - 0.5, siteBox[1] - 0.3, siteBox[2] + 0.5, siteBox[3] + 0.3] } : { box } };
}
scenes.forEach((s) => (s.plan = plan(s)));

// ---- Map ---------------------------------------------------------------------------------------------------------
const fc = (features) => ({ type: "FeatureCollection", features });
const evidence = record.features.filter((f) => f.properties.role === "evidence").map((f) => ({ ...f, id: Number(f.properties.fid.slice(1)) }));
const themeColour = ["match", ["get", "theme"], ...Object.entries(TOPIC).flatMap(([k, v]) => [k, v[1]]), GREY];

const baseStyle = TILES ? "https://tiles.openfreemap.org/styles/positron" : {
  version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#dfe9ec" } }] };
const map = new maplibregl.Map({ container: "map", style: baseStyle, interactive: false, attributionControl: false,
  fadeDuration: 0, preserveDrawingBuffer: true, center: siteMid, zoom: 9 });
await new Promise((r) => map.once("load", r));

if (!TILES) {
  map.addSource("isles", { type: "geojson", data: fc(ref.isles) });
  map.addLayer({ id: "land", type: "fill", source: "isles", paint: { "fill-color": "#f7f8f5" } });
  map.addSource("nations", { type: "geojson", data: fc(ref.nations) });
  map.addLayer({ id: "nations", type: "line", source: "nations", paint: { "line-color": "#b9c6c9", "line-width": 1.2, "line-dasharray": [3, 2] } });
}
map.addSource("ev", { type: "geojson", data: fc(evidence) });
const focusOp = (on, off) => ["case", ["boolean", ["feature-state", "focus"], false], on, off];
map.addLayer({ id: "ev-fill", type: "fill", source: "ev", filter: ["==", ["geometry-type"], "Polygon"],
  paint: { "fill-color": themeColour, "fill-opacity": focusOp(0.28, 0) } });
map.addLayer({ id: "ev-edge", type: "line", source: "ev", filter: ["==", ["geometry-type"], "Polygon"],
  paint: { "line-color": themeColour, "line-width": 2, "line-opacity": focusOp(0.95, 0) } });
map.addLayer({ id: "ev-line", type: "line", source: "ev", filter: ["==", ["geometry-type"], "LineString"],
  paint: { "line-color": themeColour, "line-width": focusOp(4, 1), "line-opacity": focusOp(1, 0) } });
// Pipelines share infrastructure grey with power lines (Tobler: colour never carries identity alone), so a white dash marks them.
const PIPES = new Set(run.flags.filter((f) => /pipeline/.test(f.relevance?.check || "")).flatMap((f) => f.fids || []));
map.addLayer({ id: "ev-pipe", type: "line", source: "ev", filter: ["in", ["get", "fid"], ["literal", [...PIPES]]],
  paint: { "line-color": "#f7f8f5", "line-width": 2, "line-dasharray": [2, 2], "line-opacity": focusOp(1, 0) } });
map.addSource("site", { type: "geojson", data: fc([site]) });
map.addLayer({ id: "site-fill", type: "fill", source: "site", paint: { "fill-color": SITE, "fill-opacity": 0.07 } });
map.addLayer({ id: "site-halo", type: "line", source: "site", paint: { "line-color": "#fff", "line-width": 7 } });
map.addLayer({ id: "site-line", type: "line", source: "site", paint: { "line-color": SITE, "line-width": 3.5 } });
map.addLayer({ id: "ev-point", type: "circle", source: "ev", filter: ["==", ["geometry-type"], "Point"],
  paint: { "circle-color": themeColour, "circle-radius": 9, "circle-stroke-color": "#fff", "circle-stroke-width": 2.5, "circle-opacity": focusOp(1, 0), "circle-stroke-opacity": focusOp(1, 0) } });

// Opacity animation: each scene's features fade in; MapLibre can't tween feature-state, so tween the layer opacity.
const FADE_LAYERS = [["ev-fill", "fill-opacity", 0.28], ["ev-edge", "line-opacity", 0.95], ["ev-line", "line-opacity", 1], ["ev-point", "circle-opacity", 1], ["ev-point", "circle-stroke-opacity", 1], ["ev-pipe", "line-opacity", 1]];
let focusedScene = -1;
function setFocus(s, k) {
  if (focusedScene !== s.i) {
    for (const f of evidence) map.setFeatureState({ source: "ev", id: f.id }, { focus: s.plan.fids.has(f.properties.fid) });
    focusedScene = s.i;
  }
  for (const [layer, prop, full] of FADE_LAYERS) map.setPaintProperty(layer, prop, focusOp(full * k, 0));
}

function cameraFor(s) {
  const wide = s.plan.wide;
  const pad = { top: 250, bottom: 270, left: 110, right: wide ? 110 : 820 };
  const cam = map.cameraForBounds(s.plan.camera.box, { padding: pad, maxZoom: 12.2 });
  return { center: cam.center.toArray ? cam.center.toArray() : [cam.center.lng, cam.center.lat], zoom: cam.zoom };
}
scenes.forEach((s) => (s.cam = cameraFor(s)));
const lerp = (a, b, k) => a + (b - a) * k;

// ---- Panel, labels, full-screen scenes ------------------------------------------------------------------------
const chapters = $("#chapters");
chapters.innerHTML = scenes.map((s) => `<div style="--w:${s.dur.toFixed(2)}"><span>${s.title}</span><i></i></div>`).join("");
$("#brand-sub").textContent = `${run.site.name} · ${run.site.asset_label} screen`;

function cardsFor(s) {
  const c = TOPIC[s.plan.theme]?.[1] || "var(--sea)";
  if (s.visual.kind === "gaps") {
    return s.facts.map((f) => (f.shown.startsWith("Not checked")
      ? `<div class="card gap"><small>${f.label}</small><div>${f.shown}</div></div>`
      : `<div class="card" style="--c:${GREEN}"><small>${f.label}</small><div>${f.shown}</div></div>`));
  }
  return s.facts.map((f) => `<div class="card" style="--c:${c}"><small>${f.label}</small><div>${f.shown ?? f.value}</div></div>`);
}
function fullFor(s) {
  const h = run.headline;
  if (s.visual.kind === "title") return `<div class="title-block"><div class="eyebrow">Tobler screening briefing</div><h1>${run.site.name}</h1>
    <p>${run.site.area_km2.toFixed(1)} km² · ${run.site.asset_label} · ${run.site.stage}</p></div>`;
  if (s.visual.kind === "stats") return `<div class="stats-head">At a glance</div><div class="stats">
    <div class="stat"><b data-n="${h.checks}">0</b><span>checks run</span><em>out to ${run.reach.furthest_km} km</em></div>
    <div class="stat flags"><b data-n="${h.flags}">0</b><span>flags</span><em>${h.direct} on the site · ${h.in_range} nearby</em></div>
    <div class="stat gaps"><b data-n="${h.not_checked}">0</b><span>not checked</span><em>said plainly, not hidden</em></div></div>`;
  if (s.visual.kind === "end") {
    return `<div class="end"><img src="tobler.svg" alt=""><h1>Desk screen, not a survey</h1>
    <p>Not checked never means nothing there. The full report, the map series and every source with its licence are linked from the run.</p>
    <p class="small">Run ${run.id} · ${new Date(run.finished_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} · model ${run.model}<br>
    Script written by AI from the run record · Voice: ElevenLabs · Map data: Natural Earth, ONS (OGL v3), and the sources in the report</p></div>`;
  }
  return "";
}

let builtScene = -1;
function build(s) {
  if (builtScene === s.i) return;
  builtScene = s.i;
  $("#stage").classList.toggle("wide", s.plan.wide);
  $("#panel").style.display = s.plan.wide ? "none" : "";
  $("#chip").textContent = s.visual.kind === "gaps" ? "Gaps" : s.plan.theme ? TOPIC[s.plan.theme][0] : "The site";
  $("#chip").style.setProperty("--chip", s.visual.kind === "gaps" ? OCHRE : TOPIC[s.plan.theme]?.[1] || SITE);
  $("#scene-title").textContent = s.title;
  $("#cards").innerHTML = cardsFor(s).join("");
  $("#full").innerHTML = fullFor(s);
  $("#full").classList.toggle("on", s.plan.wide);
  $("#labels").innerHTML = "";
  chapters.querySelectorAll("div").forEach((d, i) => d.classList.toggle("now", i === s.i));
}

// Captions: the sentence being spoken, with sentence times shared out by length.
function captionAt(s, lt) {
  const parts = s.text.match(/[^.!?:]+[.!?:]+["']?|\S[^.!?:]*$/g) || [s.text];
  const total = parts.reduce((a, p) => a + p.length, 0);
  let acc = LEAD;
  for (const p of parts) { const d = (p.length / total) * s.voice; if (lt < acc + d) return p.trim(); acc += d; }
  return lt < LEAD + s.voice + 0.3 ? parts.at(-1).trim() : "";
}

function drawLabels(s, k) {
  const out = [];
  const pt = map.project(siteMid);
  if (s.visual.map === "locator" || s.visual.focus === "site") out.push(`<div class="lab site" style="left:${pt.x}px;top:${pt.y - 10}px">${run.site.name}</div>`);
  if (!s.plan.wide) {
    for (const t of TILES ? [] : ref.towns) {
      const p = map.project([t.lon, t.lat]);
      if (p.x > 60 && p.x < 1100 && p.y > 140 && p.y < 860) out.push(`<div class="town" style="left:${p.x}px;top:${p.y}px">${t.name}</div>`);
    }
    const placed = [];
    s.plan.labels.forEach((l, i) => {
      const a = ramp(k, 0.1 + i * 0.12, 0.25);
      if (!a) return;
      const p = map.project(anchorOf(featById[l.fid]));
      const w = (l.name.length + l.sub.length) * 12.5 + 50, h = 46;
      let y = p.y - 14, lift = 0;
      // Lift a label until it clears the ones already placed; the stalk stretches to keep it tied to its point.
      while (placed.some((b) => Math.abs(b.x - p.x) < (b.w + w) / 2 && Math.abs(b.y - y) < h) && lift < 400) { y -= 8; lift += 8; }
      placed.push({ x: p.x, y, w });
      out.push(`<div class="lab" style="--c:${l.c};--stalk:${8 + lift}px;left:${p.x}px;top:${y}px;opacity:${a}">${l.name}<em>${l.sub}</em></div>`);
    });
  }
  $("#labels").innerHTML = out.join("");
}

// ---- render(t) ------------------------------------------------------------------------------------------------
export async function render(t) {
  t = clamp(t, 0, TOTAL - 1e-3);
  const s = scenes.find((x) => t >= x.start && t < x.start + x.dur) || scenes.at(-1);
  const lt = t - s.start, k = lt / s.dur;
  build(s);

  // Camera: glide from the last scene's view over the first 1.8 s, then drift in slowly.
  const prev = scenes[s.i - 1]?.cam || s.cam;
  const m = ramp(lt, 0, 1.8);
  const drift = s.visual.map === "locator" ? 0.6 * ease(clamp(lt / s.dur)) : 0.18 * clamp(lt / s.dur);
  map.jumpTo({ center: [lerp(prev.center[0], s.cam.center[0], m), lerp(prev.center[1], s.cam.center[1], m)], zoom: lerp(prev.zoom, s.cam.zoom, m) + drift });
  setFocus(s, ramp(lt, 0.8, 1.2));

  // Shade over the map for full-screen scenes.
  const shade = { title: 0.62, stats: 0.88, end: 1 }[s.visual.kind] ?? 0;
  const prevShade = { title: 0.62, stats: 0.88, end: 1 }[scenes[s.i - 1]?.visual.kind] ?? 0;
  $("#shade").style.opacity = lerp(prevShade, shade, ramp(lt, 0, 0.8));

  // Panel cards: one by one through the voice.
  const cards = [...$("#cards").children];
  cards.forEach((el, i) => {
    const a = ramp(lt, LEAD + (s.voice * (0.05 + (0.8 * i) / Math.max(1, cards.length))), 0.5);
    el.style.opacity = a; el.style.transform = `translateX(${(1 - a) * 40}px)`;
  });
  $("#panel").style.transform = `translateX(${(1 - ramp(lt, 0, 0.6)) * (scenes[s.i - 1]?.plan.wide ? 700 : 0)}px)`;

  // Full-screen scene animation.
  const full = $("#full");
  full.style.opacity = s.plan.wide ? ramp(lt, 0.2, 0.7) : 0;
  full.querySelectorAll(".stat").forEach((el, i) => {
    const a = ramp(lt, LEAD + i * (s.voice / 3.2), 0.6);
    el.style.opacity = a; el.style.transform = `translateY(${(1 - a) * 30}px)`;
    const b = el.querySelector("b"); b.textContent = Math.round(+b.dataset.n * ramp(lt, LEAD + i * (s.voice / 3.2), 1.2));
  });

  // Captions, chapters, voice bars.
  $("#caption span").textContent = CAPTIONS ? captionAt(s, lt) : "";
  chapters.querySelectorAll("div").forEach((d, i) => d.style.setProperty("--p", `${i < s.i ? 100 : i > s.i ? 0 : 100 * k}%`));
  const talking = lt > LEAD && lt < LEAD + s.voice;
  document.querySelectorAll("#voice i").forEach((el, i) => el.style.setProperty("--h", `${talking ? 8 + 14 * Math.abs(Math.sin(t * (7 + i * 2.3) + i)) : 6}px`));

  await new Promise((r) => (map.loaded() && !map.isMoving() ? requestAnimationFrame(() => r()) : map.once("idle", r)));
  drawLabels(s, clamp((lt - 0.8) / Math.max(1, s.voice)));
  await new Promise((r) => requestAnimationFrame(() => r()));
}

window.player = { render, TOTAL, scenes: scenes.map(({ id, title, start, dur, voice }) => ({ id, title, start, dur, voice })) };
window.playerReady = true;

// Plain playback in a browser (no audio yet): ?play=1
if (P.get("play") === "1") {
  const t0 = performance.now();
  const tick = async () => { await render((performance.now() - t0) / 1000); requestAnimationFrame(tick); };
  tick();
} else render(+(P.get("t") || 0));
