// A visual in the Crispy Tenders design system, rendered to PNG for WhatsApp: one fixed template, filled from data.
// The agent describes what to show (a pipeline, one tender's requirements); it never writes HTML, so every image looks the same.
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { z } from "zod";

const STATE = { met: ["#34c759", "✓"], likely: ["#ff9f0a", "?"], hard: ["#ff3b30", "!"], unknown: ["#a1a1a1", "–"] } as const;
const state = z.enum(["met", "likely", "hard", "unknown"]);

export const visualSchema = {
  label: z.string().max(60).optional().describe("small caps line above the title, e.g. 'Pipeline · Verda'"),
  title: z.string().min(1).max(90).describe("the headline, e.g. '6 open tenders' or the tender's title"),
  stats: z.array(z.object({ label: z.string().max(24), value: z.string().max(14) })).max(4).optional().describe("up to 4 big numbers"),
  rows: z.array(z.object({
    title: z.string().min(1).max(110),
    sub: z.string().max(110).optional().describe("buyer, or a requirement's note"),
    country: z.string().regex(/^[A-Z]{2}$/).optional().describe("ISO code, shown as a chip"),
    value: z.string().max(14).optional().describe("e.g. €44M"),
    deadline: z.string().max(16).optional().describe("e.g. '7 Dec' or '4 days'"),
    urgent: z.boolean().optional().describe("deadline within 14 days: shown red"),
    fit: z.number().int().min(0).max(5).optional(),
    reqs: z.array(state).max(16).optional().describe("one state per requirement of the tender: a coloured bar"),
    state: state.optional().describe("this row is one requirement: met ✓, likely ?, hard !, unknown –"),
  })).min(1).max(8),
  footer: z.string().max(80).optional(),
};
export type Visual = z.infer<z.ZodObject<typeof visualSchema>>;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const font = (file: string) => readFileSync(new URL(`./fonts/${file}`, import.meta.url)).toString("base64");

export function html(v: Visual): string {
  // A column shows when any row uses it, so rows line up: an empty slot keeps its width.
  const has = (k: "fit" | "value" | "deadline" | "reqs") => v.rows.some((r) => r[k] !== undefined)
  const row = (r: Visual["rows"][number]) => {
    const glyph = r.state ? `<i class="st" style="background:${STATE[r.state][0]}">${STATE[r.state][1]}</i>` : "";
    const fit = !has("fit") ? "" : r.fit === undefined ? `<span class="fit"></span>` : `<span class="fit">${[0, 1, 2, 3, 4].map((i) => `<i${i < r.fit! ? " class=on" : ""}></i>`).join("")}</span>`;
    const bar = r.reqs?.length ? `<span class="bar">${[...r.reqs].sort((a, b) => "mluh".indexOf(a[0]) - "mluh".indexOf(b[0])).map((s) => `<i style="background:${STATE[s][0]}"></i>`).join("")}</span>
      <small>${r.reqs.filter((s) => s === "met").length}/${r.reqs.length} met</small>` : "";
    return `<li>${glyph}<div class="main"><b>${esc(r.title)}</b>${r.sub || r.country ? `<small>${r.country ? `<span class="cc">${r.country}</span>` : ""}${esc(r.sub ?? "")}</small>` : ""}</div>
      <div class="side">${fit}${has("value") ? `<span class="mono">${esc(r.value ?? "")}</span>` : ""}${has("deadline") ? `<span class="dl${r.urgent ? " urgent" : ""}">${esc(r.deadline ?? "")}</span>` : ""}${has("reqs") ? `<span class="req">${bar}</span>` : ""}</div></li>`;
  };
  return `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Inter; src: url(data:font/woff2;base64,${font("inter.woff2")}) format("woff2"); font-weight: 100 900; }
@font-face { font-family: Mono; src: url(data:font/woff2;base64,${font("jetbrains-mono.woff2")}) format("woff2"); font-weight: 100 800; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { width: 720px; padding: 24px 30px 30px 24px; background: #fff; font: 15px/1.45 Inter, sans-serif; color: #000114; font-feature-settings: "cv11", "ss01"; }
.win { border: 1px solid #000114; box-shadow: 6px 6px 0 #000114; background: #fff; }
.bar-top { display: flex; align-items: center; gap: 10px; height: 34px; padding: 0 12px; background: #e7e7e7; border-bottom: 1px solid #000114; font: 500 13px Mono, monospace; }
.lights { display: flex; gap: 4px; } .lights i { width: 9px; height: 9px; } .lights i:nth-child(1) { background: #000114; } .lights i:nth-child(2) { background: #9c93ff; } .lights i:nth-child(3) { background: #c0baff; }
.body { padding: 22px 24px 18px; }
.label { font: 500 11px Mono, monospace; letter-spacing: .09em; text-transform: uppercase; color: #5c5f67; }
h1 { margin-top: 4px; font-size: 30px; font-weight: 500; letter-spacing: -.02em; line-height: 1.12; }
.stats { display: flex; gap: 32px; margin-top: 18px; }
.stats b { display: block; font-size: 28px; font-weight: 400; letter-spacing: -.02em; line-height: 1.1; }
ul { list-style: none; margin-top: 18px; border-top: 1px solid #e7e7e7; }
li { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid #e7e7e7; }
li:last-child { border-bottom: 0; padding-bottom: 2px; }
.main { flex: 1; min-width: 0; } .main b { display: block; font-weight: 500; }
small { display: block; font-size: 13px; color: #5c5f67; margin-top: 1px; }
.cc { display: inline-block; font: 500 10px/1.6 Mono, monospace; padding: 0 4px; margin-right: 6px; box-shadow: inset 0 0 0 1px #000114; color: #000114; vertical-align: 1px; }
.side { display: flex; align-items: center; gap: 16px; flex: none; }
.mono { font: 13px Mono, monospace; width: 54px; text-align: right; }
.dl { font-size: 15px; font-weight: 500; min-width: 64px; } .dl.urgent { color: #ff3b30; }
.fit { display: flex; gap: 2px; width: 53px; } .fit i { width: 9px; height: 9px; box-shadow: inset 0 0 0 1px #2f0ac2; } .fit i.on { background: #2f0ac2; }
.req { display: grid; gap: 3px; min-width: 92px; } .req small { margin: 0; font-size: 11px; }
.bar { display: flex; gap: 2px; } .bar i { width: 9px; height: 9px; }
.st { display: grid; place-items: center; width: 20px; height: 20px; flex: none; color: #fff; font: 700 12px Mono, monospace; font-style: normal; }
.foot { display: flex; justify-content: space-between; padding: 9px 12px; border-top: 1px solid #e7e7e7; font: 12px Inter, sans-serif; color: #5c5f67; }
.foot b { font: 500 12px Mono, monospace; color: #000114; }
</style><div class="win"><div class="bar-top"><span class="lights"><i></i><i></i><i></i></span>crispy-tenders</div><div class="body">
${v.label ? `<div class="label">${esc(v.label)}</div>` : ""}<h1>${esc(v.title)}</h1>
${v.stats?.length ? `<div class="stats">${v.stats.map((s) => `<div><span class="label">${esc(s.label)}</span><b>${esc(s.value)}</b></div>`).join("")}</div>` : ""}
<ul>${v.rows.map(row).join("")}</ul></div>
<div class="foot"><span>${esc(v.footer ?? "")}</span><b>crispytenders.app</b></div></div>`;
}

/** PNG at 2× of the card. */
export async function render(v: Visual): Promise<Buffer> {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 720, height: 400 }, deviceScaleFactor: 2 });
    await page.setContent(html(v), { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    return await page.locator("body").screenshot({ type: "png" });
  } finally { await browser.close(); }
}
