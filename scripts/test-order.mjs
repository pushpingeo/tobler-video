// Plays every scene and checks the panel cards arrive top to bottom.
//   node scripts/test-order.mjs scoop-hill hartley
import { openPlayer } from "./stills.mjs";
const [brief = "scoop-hill", voice = "hartley"] = process.argv.slice(2);
const { browser, page } = await openPlayer({ brief, query: `&voice=${voice}` });
const r = await page.evaluate(async () => {
  const out = {};
  for (const s of window.player.scenes) {
    const times = [];
    for (let t = s.start; t < s.start + s.dur; t += 0.25) {
      await window.player.render(t);
      const op = [...document.querySelectorAll("#cards .card")].map((c) => +c.style.opacity > 0.05);
      op.forEach((v, i) => { if (v && times[i] == null) times[i] = +(t - s.start).toFixed(2); });
    }
    out[s.id] = times;
  }
  return out;
});
let bad = 0;
for (const [id, t] of Object.entries(r)) { const ok = t.every((x, i) => i === 0 || x >= t[i - 1]); if (!ok) bad++; console.log(id, t.join(" "), ok ? "in order" : "OUT OF ORDER"); }
await browser.close(); process.exit(bad ? 1 : 0);
