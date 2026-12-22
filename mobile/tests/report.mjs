// Builds one page from an "App check" run: every step's picture, iPhone and Android side by side,
// with the phone and OS each ran on and where a step failed. Usage:
//   node mobile/tests/report.mjs <folder with app-check-ios and app-check-android> <out.html>
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, out] = process.argv.slice(2);
const sides = ["ios", "android"].map((p) => {
  const base = join(dir, `app-check-${p}`);
  const read = (f) => (existsSync(join(base, f)) ? readFileSync(join(base, f), "utf8").trim() : "");
  // Maestro keeps takeScreenshot pictures under maestro/<run>/<flow>/takeScreenshot/shots.
  const found = new Map();
  const walk = (d) => {
    if (!existsSync(d)) return;
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/^\d\d-.*\.png$/.test(f)) found.set(f, p);
    }
  };
  walk(base);
  const shots = [...found.keys()].sort();
  const log = read("maestro.log");
  const failed = /FAILED|Assertion is false|not found/i.test(log) ? (log.split("\n").find((l) => /FAILED|not found|Assertion/i.test(l)) ?? "") : "";
  return {
    p, base, shots, found, failed,
    device: read("device.txt"), os: read("os-version.txt"),
    last: existsSync(join(base, "last-screen.png")) ? join(base, "last-screen.png") : "",
  };
});
const img = (f) => `data:image/png;base64,${readFileSync(f).toString("base64")}`;
const steps = Array.from(new Set(sides.flatMap((s) => s.shots))).sort();
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const title = (f) => f.replace(/\.png$/, "").replace(/^\d+-/, "").replace(/-/g, " ");
const head = (s) => `<div class="side"><h3>${s.p === "ios" ? "iPhone" : "Android"}</h3><p>${esc(s.device || "—")}<br>${esc(s.os || "")}</p>
  <p class="${s.failed ? "bad" : "ok"}">${s.shots.length} screens${s.failed ? ` · stopped: ${esc(s.failed.slice(0, 160))}` : " · walked through"}</p></div>`;
const cell = (s, f) => (s.shots.includes(f) ? `<img src="${img(s.found.get(f))}" alt="">` : `<div class="missing">not reached</div>`);
writeFileSync(out, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Loro app check</title>
<style>body{font:15px/1.45 system-ui;margin:0;background:#f5f8f3;color:#14261d}main{max-width:1100px;margin:0 auto;padding:28px}
.top{display:grid;grid-template-columns:1fr 1fr;gap:18px}.side{background:#fff;border-radius:14px;padding:14px 18px}
.row{display:grid;grid-template-columns:180px 1fr 1fr;gap:18px;align-items:start;margin:22px 0;padding-top:18px;border-top:1px solid #dfe6df}
img{width:100%;border-radius:22px;box-shadow:0 6px 20px rgba(0,0,0,.12);background:#fff}.missing{border:2px dashed #c9d3c9;border-radius:22px;aspect-ratio:9/19;display:grid;place-items:center;color:#7b8a80}
.ok{color:#1f7a45}.bad{color:#b3261e}h2{text-transform:capitalize;font-size:17px}</style></head><body><main>
<h1>Loro app check</h1><div class="top">${sides.map(head).join("")}</div>
${steps.map((f) => `<div class="row"><h2>${esc(title(f))}</h2>${cell(sides[0], f)}${cell(sides[1], f)}</div>`).join("")}
${sides.some((s) => s.failed && s.last) ? `<div class="row"><h2>Where it stopped</h2>${sides.map((s) => (s.failed && s.last ? `<img src="${img(s.last)}">` : "<div></div>")).join("")}</div>` : ""}
</main></body></html>`);
console.log(`${out}: ${steps.length} steps`);
