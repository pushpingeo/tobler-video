// The briefing player. Everything on screen is a function of time: render(t) draws the frame at t seconds, so the
// same page plays in a browser and is filmed frame by frame for the MP4 (scripts/film.mjs). Nothing animates on
// its own clock; CSS transitions and MapLibre's camera easing are not used.
//
// Inputs: a run record (what Tobler found) and a briefing (scenes.json: what to say and show). With ?voice=name it
// also reads timing-<name>.json (scripts/timing.mjs): each clip's length and pauses, so every sentence's caption,
// card and number starts when the voice gets to it. Without a voice, lengths are estimated from the words.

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
const VOICE = P.get("voice");
// Credit a voice only where its licence asks for it (ElevenLabs free plan). Kokoro is Apache-2.0: none needed.
const VOICE_CREDIT = VOICE && !VOICE.startsWith("kokoro-") ? " · Voice: ElevenLabs" : "";
const timing = VOICE ? (await get(`../briefings/${BRIEF}/timing-${VOICE}.json`)).scenes : null;
const run = record.tobler_run;
const flagById = Object.fromEntries(run.flags.map((f) => [f.id, f]));
const featById = Object.fromEntries(record.features.filter((f) => f.properties.fid).map((f) => [f.properties.fid, f]));
const site = record.features.find((f) => f.properties.role === "site");

// ---- Sentences and when each is spoken ----
// A sentence ends at . ! ? or : followed by a space (so "asktobler.com" stays whole).
function splitSentences(text) { return (text.match(/.+?[.!?:]['"’”]?(?=\s|$)|.+$/g) || [text]).map((x) => x.trim()); }
// Where each sentence starts, in seconds into the clip. First guess by length; then each guess moves to the nearest
// pause the voice actually made, if one is close. Pauses come from the audio, so this lines up with what's heard.
function sentenceStarts(sentences, dur, pauses) {
  const total = sentences.reduce((a, x) => a + x.length, 0);
  const starts = [0];
  let acc = 0, used = -1;
  for (let i = 1; i < sentences.length; i++) {
    acc += sentences[i - 1].length;
    const guess = (acc / total) * dur, window = Math.max(1.2, 0.45 * (sentences[i - 1].length / total) * dur);
    let pick = -1;
    pauses.forEach(([a, b], j) => { if (j > used && Math.abs((a + b) / 2 - guess) < window && (pick < 0 || Math.abs((a + b) / 2 - guess) < Math.abs((pauses[pick][0] + pauses[pick][1]) / 2 - guess))) pick = j; });
    if (pick >= 0) { used = pick; starts.push(pauses[pick][1] - 0.05); } else starts.push(guess);
  }
  return starts;
}

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const numberWords = (n) => (n < 20 ? UNITS[n] : TENS[Math.floor(n / 10)] + (n % 10 ? "-" + UNITS[n % 10] : ""));

// ---- Scene timeline --------------------------------------------------------------------------------------------
const LEAD = 0.6, TAIL = 0.9; // silence before and after each scene's voice
// The opening sting plays before the first line and the closing one over the end card, so those scenes get room.
const OPEN_LEAD = 2.2, CLOSE_TAIL = 4.5;
let at = 0;
const scenes = brief.scenes.map((s, i) => {
  const voice = timing?.[s.id]?.dur ?? s.text.split(/\s+/).length / 2.45;
  const sentences = splitSentences(s.text);
  const lead = i === 0 ? OPEN_LEAD : LEAD, tail = i === brief.scenes.length - 1 ? CLOSE_TAIL : TAIL;
  const sc = { ...s, i, start: at, voice, lead, tail, dur: lead + voice + tail, sentences, sentStart: sentenceStarts(sentences, voice, timing?.[s.id]?.pauses || []) };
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
  // Things the scene names come first (the voice says "a standing stone near Poldean", so that's what gets a
  // label), then the nearest.
  const said = (s.text + " " + s.facts.map((f) => `${f.label} ${f.shown ?? ""} ${f.from}`).join(" ")).toLowerCase();
  const named = (e) => said.includes(`[${e.fid.toLowerCase()}]`) || said.includes(plainName(e.name).toLowerCase()) || said.includes(e.name.toLowerCase());
  const labels = flags.flatMap((f) => (f.evidence || []).filter((e) => e.fid && featById[e.fid])
    .sort((a, b) => (named(b) - named(a)) || (a.distance_km - b.distance_km))
    .filter((e) => f.theme !== "water" || featById[e.fid].geometry.type.includes("Line")).slice(0, f.theme === "water" ? 3 : f.theme === "heritage" ? 2 : 1)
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
  const pad = { top: 230, bottom: 280, left: 110, right: wide ? 110 : 820 };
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
    <div class="stat"><b data-n="${h.checks}">0</b><span>kinds of constraint looked at</span><em>protected habitats to pipelines</em></div>
    <div class="stat flags"><b data-n="${h.flags}">0</b><span>need a closer look</span><em>${h.direct} on the site · ${h.in_range} nearby</em></div>
    <div class="stat gaps"><b data-n="${h.not_checked}">0</b><span>couldn't be looked at</span><em>listed, with the reason</em></div></div>`;
  if (s.visual.kind === "end") {
    return `<div class="end"><div class="end-main"><div><img class="logo" src="tobler.svg" alt=""><h1>Desk screen, not a survey</h1>
    <p>“Not checked” never means “nothing there”. The full report, the map series and every source with its licence are at <b>asktobler.com</b>.</p></div>
    <figure class="qr"><img src="qr-asktobler.svg" alt="QR code for asktobler.com"><figcaption>asktobler.com</figcaption></figure></div>
    <p class="small">Run ${run.id} · ${new Date(run.finished_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} · model ${run.model}<br>
    Script written by AI from the run record${VOICE_CREDIT} · Map data: Natural Earth, ONS (OGL v3), and the sources in the report</p></div>`;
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
  $("#inset").innerHTML = s.visual.inset ? insetSvg() : "";
  placements = new Map();
  chapters.querySelectorAll("div").forEach((d, i) => d.classList.toggle("now", i === s.i));
}

// Captions: the sentence being spoken.
function sentenceAt(s, lt) {
  const v = lt - s.lead;
  if (v < 0) return -1;
  let k = 0;
  s.sentStart.forEach((st, i) => { if (v >= st) k = i; });
  return k;
}
function captionAt(s, lt) {
  const k = sentenceAt(s, lt);
  return k < 0 || lt > s.lead + s.voice + 0.4 ? "" : s.sentences[k];
}
// Which sentence a card belongs to: the first that names it, else spread through the scene.
function cardSentence(s, f, i, n) {
  const STOP = new Set(["site", "from", "boundary", "with", "under", "near", "part", "away", "cross", "crosses", "checked", "service"]);
  const words = (`${f.shown ?? ""} ${f.label}`.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !STOP.has(w));
  // Whole words only: "land" must not match "upland".
  const hit = s.sentences.findIndex((x) => words.some((w) => new RegExp(`\\b${w}\\b`).test(x.toLowerCase())));
  return hit >= 0 ? hit : Math.min(s.sentences.length - 1, Math.floor((i * s.sentences.length) / n));
}

// ---- Labels with leader lines ----------------------------------------------------------------------------------
// Each label is placed once, when it first appears, at the free spot round its point that costs least: clear of
// other labels, the header, the panel and the caption; off the site; on the outward side; balanced left and right.
// Its screen offset is then kept for the scene, so labels don't hop as the camera drifts.
const measure = document.createElement("canvas").getContext("2d");
const textW = (txt, weight = 650, size = 22) => { measure.font = `${weight} ${size}px "Public Sans"`; return measure.measureText(txt).width; };
const KEEP_OUT = [[20, 20, 460, 125], [1220, 0, 1920, 1080], [40, 830, 1180, 1080]]; // header, panel, caption+chapters
const AREA = [24, 130, 1196, 828];
let placements = new Map();
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

const cross = (a, b, c, d) => { // do segments ab and cd cross?
  const o = (p, q, r) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
};
const edgePoint = (p, cx, cy, w, h) => ({ x: clamp(p.x, cx - w / 2, cx + w / 2), y: clamp(p.y, cy - h / 2, cy + h / 2) });

function place(l, p, others, siteBoxPx, mid, anchors, leaders) {
  const w = textW(l.name) + textW(l.sub, 500) + 44, h = 44;
  let best = null;
  for (const ang of [-55, -125, -35, -145, 35, 145, 55, 125, -90, 90, 0, 180]) {
    for (const r of [60, 95, 135, 180, 240, 310]) {
      const a = (ang * Math.PI) / 180, cx = p.x + r * Math.cos(a), cy = p.y + r * Math.sin(a);
      const box = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
      let cost = r * 0.6;
      cost += others.reduce((c, o) => c + overlap(box, o) * 4, 0);
      cost += KEEP_OUT.some((o) => overlap(box, o) > 0) ? 1e6 : 0; // never under the header, panel or caption
      const out = (box[0] < AREA[0] ? AREA[0] - box[0] : 0) + (box[2] > AREA[2] ? box[2] - AREA[2] : 0) + (box[1] < AREA[1] ? AREA[1] - box[1] : 0) + (box[3] > AREA[3] ? box[3] - AREA[3] : 0);
      cost += out ? 1e6 + out : 0; // never off the map area
      cost += overlap(box, siteBoxPx) * 1.2; // over the site is allowed but not liked
      cost += anchors.reduce((c, q) => c + overlap(box, [q.x - 14, q.y - 14, q.x + 14, q.y + 14]) * 8, 0); // never hide a point
      if (p.x > box[0] - 16 && p.x < box[2] + 16 && p.y > box[1] - 16 && p.y < box[3] + 16) cost += 1e5; // a label needs a visible leader
      // Balance: lean towards the side of the map with fewer labels so far.
      const left = others.filter((o) => (o[0] + o[2]) / 2 < mid.x).length, right = others.length - left;
      cost += (cx < mid.x ? left - right : right - left) * 45;
      const e = edgePoint(p, cx, cy, w, h);
      cost += leaders.filter(([a, b]) => cross(p, e, a, b)).length * 900; // leaders don't cross
      cost += others.filter((o) => cross(p, e, { x: o[0], y: o[1] }, { x: o[2], y: o[3] }) || cross(p, e, { x: o[0], y: o[3] }, { x: o[2], y: o[1] })).length * 600; // or run under labels
      const outward = (cx - mid.x) * (p.x - mid.x) + (cy - mid.y) * (p.y - mid.y);
      if (outward < 0) cost += 60; // labels pointing back across the site read badly
      if (!best || cost < best.cost) best = { cost, dx: cx - p.x, dy: cy - p.y, w, h };
    }
  }
  return best;
}

function drawLabels(s, k) {
  const html = [], lines = [];
  const pt = map.project(siteMid);
  if (s.visual.map === "locator" || s.visual.focus === "site") html.push(`<div class="lab site" style="left:${pt.x}px;top:${pt.y}px">${run.site.name}</div>`);
  if (!s.plan.wide) {
    for (const t of TILES ? [] : ref.towns) {
      const p = map.project([t.lon, t.lat]);
      if (p.x > 60 && p.x < 1100 && p.y > 140 && p.y < 860) html.push(`<div class="town" style="left:${p.x}px;top:${p.y}px">${t.name}</div>`);
    }
    const sw = map.project([siteBox[0], siteBox[1]]), ne = map.project([siteBox[2], siteBox[3]]);
    const siteBoxPx = [sw.x, ne.y, ne.x, sw.y];
    const boxes = [], leaders = [];
    const anchors = s.plan.labels.map((l) => map.project(anchorOf(featById[l.fid])));
    s.plan.labels.forEach((l, i) => {
      // A label comes in with the sentence that names it (by any of its longer words), else in turn.
      l.at ??= (() => {
        const words = (l.name.toLowerCase().match(/[a-z]{5,}/g) || []).filter((w) => !["nearest", "pipeline", "transmission"].includes(w));
        const hit = s.sentences.findIndex((x) => words.some((w) => new RegExp(`\\b${w}\\b`).test(x.toLowerCase())));
        return s.lead + (hit >= 0 ? s.sentStart[hit] : 0.8 + i * 0.6) + 0.1 * i;
      })();
      const a = ramp(k, l.at, 0.4);
      if (!a) return;
      const p = map.project(anchorOf(featById[l.fid]));
      if (!placements.has(l.fid)) placements.set(l.fid, place(l, p, boxes, siteBoxPx, pt, anchors.filter((_, j) => j !== i), leaders));
      const q = placements.get(l.fid), cx = p.x + q.dx, cy = p.y + q.dy;
      boxes.push([cx - q.w / 2 - 6, cy - q.h / 2 - 6, cx + q.w / 2 + 6, cy + q.h / 2 + 6]);
      // Leader from the point to the nearest edge of the label.
      const { x: ex, y: ey } = edgePoint(p, cx, cy, q.w, q.h);
      leaders.push([p, { x: ex, y: ey }]);
      lines.push(`<g opacity="${a}" stroke="${l.c}"><line x1="${p.x}" y1="${p.y}" x2="${ex}" y2="${ey}" stroke-width="2"/>
        <circle cx="${p.x}" cy="${p.y}" r="6" fill="#fff" stroke-width="3"/></g>`);
      html.push(`<div class="lab free" style="--c:${l.c};left:${cx}px;top:${cy}px;opacity:${a}">${l.name}<em>${l.sub}</em></div>`);
    });
  }
  $("#labels").innerHTML = `<svg class="leaders" width="1920" height="1080">${lines.join("")}</svg>` + html.join("");
}

// Which nation the site is in, from the ONS outlines (ray casting; display only, Tobler's own test is in js/ukareas.js).
function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const nationOf = (pt) => ref.nations.find((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).some((poly) => inRing(pt, poly[0])))?.properties.name;

// A small locator for the site scene: Britain and Ireland, the nations' borders and a box round the site.
function insetSvg() {
  const B = [-8.4, 49.8, 2.0, 59.0], W = 250, H = 330;
  const k = Math.cos((54.5 * Math.PI) / 180);
  const sx = W / ((B[2] - B[0]) * k), sy = H / (B[3] - B[1]), sc = Math.min(sx, sy);
  const xy = ([x, y]) => [((x - B[0]) * k * sc).toFixed(1), (H - (y - B[1]) * sc).toFixed(1)];
  const path = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).map((poly) => poly.map((ring) => "M" + ring.filter((_, i) => i % 3 === 0).map((c) => xy(c).join(",")).join("L") + "Z").join("")).join("");
  const isles = ref.isles.map((f) => `<path d="${path(f.geometry)}"/>`).join("");
  const [x, y] = xy(siteMid);
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><g fill="#e4ebeb" stroke="#9fb2b8" stroke-width=".8">${isles}</g>
    <g fill="none" stroke="#9fb2b8" stroke-width=".8" stroke-dasharray="3 2">${ref.nations.map((f) => `<path d="${path(f.geometry)}"/>`).join("")}</g>
    <rect x="${x - 9}" y="${y - 9}" width="18" height="18" fill="none" stroke="${SITE}" stroke-width="3"/></svg>
    <span>${nationOf(siteMid) ?? run.site.name}</span>`;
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
    // Cards keep the panel's order: one never arrives before the card above it.
    s.cardAt ??= s.facts.map((f, j) => s.sentStart[cardSentence(s, f, j, s.facts.length)] + 0.15 * j)
      .reduce((acc, t) => [...acc, Math.max(t, (acc.at(-1) ?? -1) + 0.4)], []);
    const a = ramp(lt, s.lead + s.cardAt[i], 0.5);
    el.style.opacity = a; el.style.transform = `translateX(${(1 - a) * 40}px)`;
  });
  $("#panel").style.transform = `translateX(${(1 - ramp(lt, 0, 0.6)) * (scenes[s.i - 1]?.plan.wide ? 700 : 0)}px)`;

  // Full-screen scene animation.
  const full = $("#full");
  full.style.opacity = s.plan.wide ? ramp(lt, 0.2, 0.7) : 0;
  full.querySelectorAll(".stat").forEach((el, i) => {
    // Each number lands on the sentence that says it ("Twelve turned up ...").
    const said = s.sentences.findIndex((x) => x.toLowerCase().includes(numberWords(+el.querySelector("b").dataset.n)));
    const at = s.lead + (said >= 0 ? s.sentStart[said] : i * (s.voice / 3.2));
    const a = ramp(lt, at, 0.6);
    el.style.opacity = a; el.style.transform = `translateY(${(1 - a) * 30}px)`;
    const b = el.querySelector("b"); b.textContent = Math.round(+b.dataset.n * ramp(lt, at, 1.2));
  });

  // Captions and chapters.
  $("#caption span").textContent = CAPTIONS ? captionAt(s, lt) : "";
  chapters.querySelectorAll("div").forEach((d, i) => d.style.setProperty("--p", `${i < s.i ? 100 : i > s.i ? 0 : 100 * k}%`));

  await new Promise((r) => (map.loaded() && !map.isMoving() ? requestAnimationFrame(() => r()) : map.once("idle", r)));
  drawLabels(s, lt);
  await new Promise((r) => requestAnimationFrame(() => r()));
}

window.player = { render, TOTAL, scenes: scenes.map(({ id, title, start, dur, voice, lead, sentences, sentStart }) => ({ id, title, start, dur, voice, lead, sentences, sentStart })) };
window.playerReady = true;

// Plain playback in a browser (no audio yet): ?play=1
if (P.get("play") === "1") {
  const t0 = performance.now();
  const tick = async () => { await render((performance.now() - t0) / 1000); requestAnimationFrame(tick); };
  tick();
} else render(+(P.get("t") || 0));
