/* Tendora design system: one page that shows the foundations, every component and the
   product patterns (tenders, requirements, deals, API) running on live local state. */
import { useEffect, useMemo, useRef, useState } from "react"
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { toast } from "sonner"
import { MoreHorizontal } from "lucide-react"

import { Button } from "@/components/ui/button"
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Toaster } from "@/components/ui/sonner"
import { Switch } from "@/components/ui/switch"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import BillingSettings from "./BillingSettings"
import "./tendora.css"

/* ---------- primitives ---------- */

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

function useInView<T extends Element>(margin = "-10% 0px") {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect() } }, { rootMargin: margin })
    io.observe(el)
    return () => io.disconnect()
  }, [margin])
  return [ref, seen] as const
}

// 8-bit icons: "#" ink, "+" electric, "o" lilac
const ICONS = {
  mark: ["#######", "#######", "...#...", "...#...", "...#...", "..###..", "..###.."],
  doc: ["#######.", "#.....##", "#.+++..#", "#......#", "#.++++.#", "#......#", "#.++++.#", "#......#", "########"],
  cert: ["..####..", ".#++++#.", "#++##++#", "#+#..#+#", "#++##++#", ".#++++#.", "..#..#..", ".#....#."],
  globe: ["...######...", "..#.+..+.#..", ".#++.++.++#.", "#..+.++.+..#", "#++++++++++#", "#..+.++.+..#", ".#++.++.++#.", "..#.+..+.#..", "...######..."],
  terminal: ["############", "#++++++++++#", "############", "#..........#", "#.#........#", "#..#.......#", "#.#...###..#", "#..........#", "############"],
  bell: [".....##.....", "....####....", "...#++++#...", "..#++++++#..", "..#++++++#..", ".#++++++++#.", "############", ".....##....."],
  stack: ["...oooooo...", "..oooooooo..", ".++++++++++.", "..++++++++..", ".##########.", "..########..", "...######..."],
}
const INK = { "#": "#000114", "+": "#2f0ac2", o: "#9c93ff" } as const
function Px({ icon, size = 28 }: { icon: keyof typeof ICONS; size?: number }) {
  const rows = ICONS[icon]
  const w = rows[0].length, h = rows.length
  return (
    <svg aria-hidden width={size} height={(size * h) / w} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges">
      {rows.flatMap((row, y) => [...row].map((c, x) => c in INK ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={INK[c as keyof typeof INK]} /> : null))}
    </svg>
  )
}

function Win({ title, action, lead, status, className, bodyClassName, children }: {
  title: React.ReactNode; action?: React.ReactNode; lead?: boolean; status?: React.ReactNode
  className?: string; bodyClassName?: string; children: React.ReactNode
}) {
  const [ref, seen] = useInView<HTMLDivElement>()
  return (
    <div ref={ref} data-drawn={seen || undefined} className={cn("td-win", lead && "is-lead", className)}>
      <div className="td-win-bar">
        <span className="td-lights" aria-hidden><i /><i /><i /></span>
        <span className="td-win-title">{title}</span>
        {action}
      </div>
      <div className={cn("td-win-body", bodyClassName)}>{children}</div>
      {status && <div className="td-win-status">{status}</div>}
    </div>
  )
}

function Reveal({ lines, className }: { lines: string[]; className?: string }) {
  const [ref, seen] = useInView<HTMLHeadingElement>("0px")
  return (
    <h2 ref={ref} data-in={seen || undefined} className={cn("td-reveal", className)}>
      {lines.map((l, i) => <span key={l} className="td-reveal-line"><span style={{ "--i": i } as React.CSSProperties}>{l}</span></span>)}
    </h2>
  )
}

const TextLink = ({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) => (
  <button type="button" onClick={onClick} className="td-link">{children}<span aria-hidden className="td-arrow">→</span></button>
)

const Starburst = () => (
  <svg aria-hidden viewBox="0 0 20 20" className="td-starburst">
    {Array.from({ length: 8 }, (_, i) => <rect key={i} x="9" y="1" width="2" height="5" fill="currentColor" opacity={0.25 + (i / 8) * 0.75} transform={`rotate(${i * 45} 10 10)`} />)}
  </svg>
)

const Tag = ({ children, tone = "new" }: { children: React.ReactNode; tone?: "new" | "ink" | "line" }) =>
  <span className={cn("td-tag", `is-${tone}`)}>{children}</span>

const Meter = ({ value, max, segments = 24 }: { value: number; max: number; segments?: number }) => (
  <span className="td-meter" aria-label={`${value} of ${max}`}>
    {Array.from({ length: segments }, (_, i) => <i key={i} data-on={i < Math.round((value / max) * segments) || undefined} />)}
  </span>
)

function PixelField() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    const cell = 12, gap = 3
    const shades = ["#c0baff", "#9c93ff", "#6244f2", "#2f0ac2"]
    let cells: { x: number; y: number; c: string; o: boolean }[] = []
    let seed = 7
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280
    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      for (const p of cells) {
        if (p.o) { ctx.strokeStyle = "#6244f2"; ctx.lineWidth = 1; ctx.strokeRect(p.x + 0.5, p.y + 0.5, cell - 1, cell - 1) }
        else { ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, cell, cell) }
      }
    }
    // two ridges rising from the edges over a low band
    const build = () => {
      const { width, height } = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = width * dpr; canvas.height = height * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      seed = 7; cells = []
      const cols = Math.ceil(width / (cell + gap)), rows = Math.ceil(height / (cell + gap))
      for (let x = 0; x < cols; x++) {
        const edge = Math.min(x / (cols - 1), 1 - x / (cols - 1)) * 2
        const ridge = Math.pow(Math.max(0, 1 - edge * 1.3), 1.25) * (0.82 + rnd() * 0.18)
        const h = Math.max(Math.round(rows * ridge), 2 + Math.round(rnd() * 1.4))
        for (let y = rows - h; y < rows; y++) {
          if (rnd() < 0.1) continue
          const depth = (y - (rows - h)) / Math.max(1, h)
          cells.push({ x: x * (cell + gap), y: y * (cell + gap), c: shades[Math.min(3, Math.floor(depth * 4 + rnd() * 0.9))], o: rnd() < 0.05 })
        }
      }
      draw()
    }
    build()
    const ro = new ResizeObserver(build); ro.observe(canvas)
    // each tick restores the last batch and flips a new one, so the field never drifts
    let flipped: { p: (typeof cells)[number]; o: boolean }[] = []
    const tick = reduced() ? 0 : window.setInterval(() => {
      for (const f of flipped) f.p.o = f.o
      flipped = []
      for (let k = 0; k < 6 && cells.length; k++) {
        const p = cells[Math.floor(Math.random() * cells.length)]
        flipped.push({ p, o: p.o }); p.o = !p.o
      }
      draw()
    }, 220)
    return () => { ro.disconnect(); clearInterval(tick) }
  }, [])
  return <canvas ref={ref} aria-hidden className="td-field" />
}

/* ---------- data (examples only) ---------- */

type ReqState = "met" | "likely" | "hard"
type Req = { name: string; state: ReqState; note: string; help?: string }
type Tender = { id: string; title: string; buyer: string; country: string; type: "Services" | "Supplies" | "Works"; value: number; days: number; fit: number; reqs: Req[] }
type Stage = "preparing" | "submitted" | "won" | "lost"
type Deal = { id: string; title: string; buyer: string; value: number; chance: number; stage: Stage }

const TENDERS: Tender[] = [
  { id: "t1", title: "Cloud hosting for municipal services", buyer: "City of Tampere", country: "FI", type: "Services", value: 480_000, days: 42, fit: 86, reqs: [
    { name: "Turnover of €2M or more in each of the last 3 years", state: "met", note: "From your 2023–2025 accounts" },
    { name: "Two references of similar size", state: "met", note: "Bergen hosting, Uppsala portal" },
    { name: "Data stays in the EU", state: "met", note: "Your hosting runs in Frankfurt" },
    { name: "Tax compliance certificate", state: "likely", note: "Order online, about 5 working days", help: "Ordering the certificate" },
    { name: "Support in Finnish", state: "likely", note: "Partner with a local subcontractor", help: "Finding Finnish-speaking partners" },
    { name: "ISO 27001 certificate", state: "hard", note: "6–9 months with an accredited auditor", help: "Shortlisting auditors" },
  ] },
  { id: "t2", title: "Data protection audit, 2027–2028", buyer: "State of Bavaria", country: "DE", type: "Services", value: 95_000, days: 12, fit: 92, reqs: [
    { name: "Certified data protection officers on staff", state: "met", note: "2 of 2 required" },
    { name: "German-language reporting", state: "met", note: "All reports in German" },
    { name: "Liability insurance of €1M", state: "likely", note: "Raise your current cover", help: "Asking your insurer" },
  ] },
  { id: "t3", title: "E-bikes for municipal staff", buyer: "Municipality of Aarhus", country: "DK", type: "Supplies", value: 210_000, days: 27, fit: 64, reqs: [
    { name: "Delivery within 60 days", state: "met", note: "Stock in Hamburg" },
    { name: "Service partner within 25 km", state: "hard", note: "No partner in Aarhus yet", help: "Finding service partners" },
  ] },
  { id: "t4", title: "School ventilation renovation", buyer: "City of Bergen", country: "NO", type: "Works", value: 1_200_000, days: 58, fit: 41, reqs: [
    { name: "Norwegian construction approval", state: "hard", note: "Needs a local entity", help: "Explaining approval steps" },
    { name: "Turnover of €5M or more", state: "hard", note: "Your turnover is €3.1M" },
  ] },
]
const SEED_DEALS: Deal[] = [
  { id: "d1", title: "IT support desk", buyer: "City of Turku", value: 320_000, chance: 61, stage: "submitted" },
  { id: "d2", title: "Website relaunch", buyer: "City of Malmö", value: 140_000, chance: 100, stage: "won" },
  { id: "d3", title: "Fleet telematics", buyer: "Ruter, Oslo", value: 560_000, chance: 0, stage: "lost" },
]
const STAGES: { id: Stage; name: string }[] = [
  { id: "preparing", name: "Preparing" }, { id: "submitted", name: "Submitted" }, { id: "won", name: "Won" }, { id: "lost", name: "Lost" },
]
const VIEWS = [
  { id: "all", name: "All matches", note: "Every tender that fits your profile", col: null },
  { id: "soon", name: "Closing soon", note: "Deadline within 30 days", col: "deadline" },
  { id: "fit", name: "Best fit", note: "Fit of 80% or more", col: "fit" },
] as const
type View = (typeof VIEWS)[number]["id"]
const VIEW_COPY: Record<View, [string, string]> = {
  all: ["Tenders your company can win", "Matched from your profile across EU and national portals. Pick one to see its requirements."],
  soon: ["Decide these first", "Deadlines inside the next 30 days. The agent needs about a week to prepare an application."],
  fit: ["Your strongest matches", "You already meet most requirements. These are the cheapest wins."],
}
const MARKETS = [
  { id: "eu", name: "EU · TED", tag: true, note: "Tenders Electronic Daily", open: "4,812", avg: "€640k", fit: "37" },
  { id: "de", name: "Germany", tag: false, note: "Federal and state portals", open: "2,106", avg: "€310k", fit: "14" },
  { id: "nordics", name: "Nordics", tag: true, note: "FI · SE · DK · NO", open: "1,394", avg: "€420k", fit: "22" },
  { id: "uk", name: "UK", tag: true, note: "Find a Tender", open: "1,877", avg: "£520k", fit: "9" },
]
const WEEKS = Array.from({ length: 12 }, (_, i) => ({ t: i, matches: [6, 9, 7, 12, 10, 15, 13, 18, 14, 21, 19, 24][i], applied: [0, 1, 1, 2, 1, 2, 3, 2, 3, 4, 3, 5][i] }))
const chartConfig = { matches: { label: "Matches", color: "#2f0ac2" }, applied: { label: "Applied", color: "#9c93ff" } } satisfies ChartConfig

const eur = (n: number) => n >= 1e6 ? `€${(n / 1e6).toFixed(1)}M` : `€${Math.round(n / 1e3)}k`
const STATE: Record<ReqState, { label: string; color: string }> = {
  met: { label: "Met", color: "#34c759" }, likely: { label: "Likely", color: "#ff9f0a" }, hard: { label: "Hard", color: "#ff3b30" },
}
const STAGE_COLOR: Record<Stage, string> = { preparing: "#6244f2", submitted: "#ff9f0a", won: "#34c759", lost: "#a1a1a1" }

const CODE: Record<string, { file: string; lines: string[]; hl: number }> = {
  Python: { file: "tenders.py", hl: 6, lines: [
    `<k>import</k> os, requests`, ``, `API = os.environ[<s>"TENDORA_API"</s>]`, `key = os.environ[<s>"TENDORA_KEY"</s>]`, ``,
    `tenders = requests.get(`, `    <s>f"{API}/tenders"</s>, <p>params</p>={<s>"min_fit"</s>: <n>80</n>},`, `    <p>headers</p>={<s>"Authorization"</s>: <s>f"Bearer {key}"</s>},`, `).json()`, ``,
    `<k>for</k> t <k>in</k> tenders:`, `    <f>print</f>(t[<s>"fit"</s>], t[<s>"deadline"</s>], t[<s>"title"</s>])`] },
  TypeScript: { file: "tenders.ts", hl: 3, lines: [
    `<k>const</k> api = process.env.TENDORA_API`, `<k>const</k> key = process.env.TENDORA_KEY`, ``,
    `<k>const</k> res = <k>await</k> <f>fetch</f>(<s>\`\${api}/tenders?min_fit=80\`</s>, {`, `  <p>headers</p>: { <p>Authorization</p>: <s>\`Bearer \${key}\`</s> },`, `})`,
    `<k>for</k> (<k>const</k> t <k>of</k> <k>await</k> res.json()) <f>console</f>.log(t.fit, t.title)`] },
  cURL: { file: "tenders.sh", hl: 2, lines: [
    `<c># an agent signs up with an email and keeps the key</c>`, `curl -X POST $TENDORA_API/signup -d <s>'{"email":"ceo@acme.eu"}'</s>`,
    `curl $TENDORA_API/tenders?min_fit=80 \\`, `  -H <s>"Authorization: Bearer $TENDORA_KEY"</s>`, ``,
    `curl -X POST $TENDORA_API/tenders/t1/apply \\`, `  -H <s>"Authorization: Bearer $TENDORA_KEY"</s>`] },
}
const hl = (line: string) => line.replace(/<(k|s|p|n|f|c)>(.*?)<\/\1>/g, '<span class="tok-$1">$2</span>')

/* ---------- page ---------- */

function TendoraNav({ settings = false }: { settings?: boolean }) {
  return (
    <header className="td-nav">
      <div className={cn("td-container td-nav-inner", !settings && "has-design-links")}>
        <a href={settings ? "/" : "#top"} className="td-logo"><Px icon="mark" size={22} /><span>Tendora</span></a>
        {!settings && (
          <nav className="td-nav-links" aria-label="Design system">
            <a href="#foundations">Foundations</a><a href="#components">Components</a><a href="#patterns">Patterns</a>
          </nav>
        )}
        <div className="td-nav-right ml-auto">
          {!settings && <a className="td-btn is-primary td-patterns-shortcut inline-flex items-center" href="#patterns">See patterns</a>}
          <a className="td-btn is-outline inline-flex items-center" href="/settings" aria-current={settings ? "page" : undefined}>Settings</a>
        </div>
      </div>
    </header>
  )
}

export default function Tendora() {
  if (window.location.pathname === "/settings" || window.location.pathname === "/settings/") {
    return (
      <div className="td">
        <TendoraNav settings />
        <main className="td-frame">
          <section className="td-settings" aria-labelledby="settings-title">
            <h1 className="td-h2 mb-6" id="settings-title">Settings</h1>
            <Win title="Subscription" className="max-w-xl">
              <BillingSettings />
            </Win>
          </section>
        </main>
      </div>
    )
  }

  return <DesignSystem />
}

function DesignSystem() {
  const [view, setView] = useState<View>("all")
  const [selected, setSelected] = useState("t1")
  const [deals, setDeals] = useState<Deal[]>(SEED_DEALS)
  const [applying, setApplying] = useState<Tender | null>(null)
  const [contact, setContact] = useState("")      // survives Esc: lives here, not in the dialog
  const [confirmed, setConfirmed] = useState(false)
  const [types, setTypes] = useState<string[]>(["Services", "Supplies"])
  const [market, setMarket] = useState(0)
  const [paused, setPaused] = useState(false)
  const [lang, setLang] = useState<keyof typeof CODE>("Python")
  const [currency, setCurrency] = useState("EUR")
  const [busy, setBusy] = useState(false)
  const [helping, setHelping] = useState<string | null>(null)

  useEffect(() => {
    if (paused || reduced()) return
    const t = setTimeout(() => setMarket((m) => (m + 1) % MARKETS.length), 4000)
    return () => clearTimeout(t)
  }, [market, paused])

  const shown = useMemo(() => TENDERS.filter((t) => view === "all" || (view === "soon" ? t.days <= 30 : t.fit >= 80)), [view])
  const tender = TENDERS.find((t) => t.id === selected) ?? TENDERS[0]
  const counts = tender.reqs.reduce((a, r) => ({ ...a, [r.state]: a[r.state] + 1 }), { met: 0, likely: 0, hard: 0 } as Record<ReqState, number>)
  const appliedTitles = new Set(deals.map((d) => d.title))
  const working = deals.some((d) => d.stage === "preparing")
  const col = VIEWS.find((v) => v.id === view)!.col
  const mk = MARKETS[market]

  const copy = (text: string, what: string) => { navigator.clipboard?.writeText(text).catch(() => {}); toast.success(`Copied ${what}`) }
  const move = (id: string, stage: Stage) => setDeals((ds) => ds.map((d) => (d.id === id ? { ...d, stage, chance: stage === "won" ? 100 : stage === "lost" ? 0 : d.chance } : d)))

  const apply = () => {
    if (!applying) return
    const t = applying
    const id = `d${Date.now()}`
    setDeals((ds) => [{ id, title: t.title, buyer: t.buyer, value: t.value, chance: Math.round(t.fit * 0.7), stage: "preparing" }, ...ds])
    setApplying(null); setContact(""); setConfirmed(false)
    toast.promise(new Promise((r) => setTimeout(r, 2600)).then(() => move(id, "submitted")), {
      loading: `Agent is preparing ${t.title}…`, success: `Submitted to ${t.buyer}`, error: "Could not submit",
    })
  }
  const help = (r: Req) => {
    setHelping(r.name)
    toast.promise(new Promise((res) => setTimeout(res, 1600)).then(() => setHelping(null)), {
      loading: `${r.help}…`, success: `Next step for “${r.name}” is in your inbox`, error: "Try again",
    })
  }

  return (
    <TooltipProvider delay={200}>
      <Toaster position="bottom-right" />
      <div className="td">
        <TendoraNav />

        <main id="top" className="td-frame">
          <section className="td-intro">
            <span className="td-label">Design system · v0.1</span>
            <h1 className="td-h1">Tendora</h1>
            <p className="td-muted max-w-2xl">shadcn/ui components dressed for Tendora: square edges, ink outlines, hard offset shadows, mono labels and motion that moves in steps.</p>
            <dl className="td-specs">
              {[["Radius", "0"], ["Type", "Inter · JetBrains Mono"], ["Accent", "#2F0AC2"], ["Shadow", "2 / 4px ink"], ["Motion", "steps(), 160–320ms"]].map(([k, v]) => (
                <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
              ))}
            </dl>
          </section>

          {/* foundations */}
          <section id="foundations" className="td-section td-split">
            <div className="td-split-side">
              <span className="td-label">01 · Foundations</span>
              <Reveal lines={["Colour, type", "and hard edges"]} className="td-h2" />
              <p className="td-muted">Two inks, one electric violet, greys for chrome. Inter for words, JetBrains Mono for labels and numbers. No radius anywhere.</p>
              <TextLink onClick={() => copy(":root{--ink:#000114;--electric:#2f0ac2;--electric-2:#6244f2;--electric-3:#9c93ff;--lilac:#c0baff;--grey-01:#e7e7e7;--grey-02:#a1a1a1;--grey-03:#4d4d4d}", "tokens")}>Copy tokens</TextLink>
            </div>
            <div className="grid gap-8">
              <Win title="tokens.css" status="Click a swatch to copy its value">
                <div className="td-swatches">
                  {[["Ink", "#000114"], ["Electric", "#2F0AC2"], ["Electric 2", "#6244F2"], ["Electric 3", "#9C93FF"], ["Lilac", "#C0BAFF"], ["Grey 01", "#E7E7E7"], ["Grey 02", "#A1A1A1"], ["Grey 03", "#4D4D4D"]].map(([n, v]) => (
                    <button key={n} type="button" className="td-swatch" onClick={() => copy(v, v)}>
                      <span style={{ background: v }} /><b>{n}</b><code>{v}</code>
                    </button>
                  ))}
                </div>
              </Win>
              <div className="grid gap-8 md:grid-cols-2">
                <Win title="type.txt">
                  <div className="td-type">
                    <div><span className="td-type-display">Aa</span><code>Inter 400 · −3%</code></div>
                    <div><span className="text-[27px] tracking-[-0.02em]">Section title</span><code>27 / 1.1</code></div>
                    <div><span className="text-[15px]">Body copy reads at 15px.</span><code>15 / 1.6</code></div>
                    <div><span className="td-label !text-[#000114]">Section label</span><code>Mono 11 · +9%</code></div>
                  </div>
                </Win>
                <Win title="rules.md">
                  <ul className="td-bullets">
                    <li><b>Radius</b> 0, always</li>
                    <li><b>Shadows</b> hard ink offsets: 2px on small controls, 4px on windows</li>
                    <li><b>Lines</b> 1px ink around, #e7e7e7 inside, 4/4 dashed guides on the page</li>
                    <li><b>Motion</b> steps(), 160 to 320ms, so things snap like pixels</li>
                    <li><b>Colour</b> electric marks the one action that matters</li>
                  </ul>
                </Win>
              </div>
              <Win title="motifs.svg" status="The field flickers a few squares per tick, always in steps">
                <div className="td-motif-field"><PixelField /></div>
                <div className="grid gap-6 md:grid-cols-2">
                  <div>
                    <span className="td-label mb-3">Pixel icons · drawn on a grid</span>
                    <div className="flex flex-wrap items-end gap-5">
                      {(["doc", "cert", "globe", "bell", "terminal", "stack"] as const).map((i) => (
                        <Tooltip key={i}><TooltipTrigger render={<span className="cursor-default" />}><Px icon={i} size={30} /></TooltipTrigger><TooltipContent>{i}</TooltipContent></Tooltip>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="td-label mb-3">Elevation · hard offsets</span>
                    <div className="td-shadows">{[2, 3, 4].map((n) => <span key={n} style={{ boxShadow: `${n}px ${n}px 0 #000114` }}>{n}px</span>)}</div>
                  </div>
                </div>
              </Win>
            </div>
          </section>

          {/* components */}
          <section id="components" className="td-section">
            <div className="td-section-head">
              <div>
                <span className="td-label">02 · Components</span>
                <Reveal lines={["Every control,", "square and stepped"]} className="td-h2" />
              </div>
            </div>
            <div className="td-grid">
              <Win title="buttons.tsx">
                <div className="flex flex-wrap gap-3">
                  <Button className="td-btn is-primary" onClick={() => toast.success("Primary action")}>Apply</Button>
                  <Button className="td-btn is-outline" onClick={() => toast("Secondary action")}>Ask an expert</Button>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button className="td-btn is-small" onClick={() => toast("Small action")}>Get help</Button>
                  <Button className="td-btn is-small" disabled>Disabled</Button>
                  <Button className="td-btn is-primary is-loading" aria-busy={busy} disabled={busy}
                    onClick={() => { setBusy(true); setTimeout(() => { setBusy(false); toast.success("Fit checked: 86%") }, 1800) }}>
                    {busy ? <><Starburst /> Checking</> : "Check fit"}
                  </Button>
                </div>
                <div className="flex flex-wrap gap-6">
                  <TextLink onClick={() => toast("Text link")}>Read requirements</TextLink>
                  <TextLink onClick={() => toast("Text link")}>Compare markets</TextLink>
                </div>
              </Win>

              <Win title="inputs.tsx">
                <div className="grid gap-2">
                  <Label htmlFor="td-company" className="td-field-label">Company name</Label>
                  <Input id="td-company" placeholder="Acme Systems GmbH" className="td-input" />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="td-site" className="td-field-label">Website</Label>
                  <InputGroup className="td-input">
                    <InputGroupAddon><InputGroupText>https://</InputGroupText></InputGroupAddon>
                    <InputGroupInput id="td-site" defaultValue="acme.eu" />
                  </InputGroup>
                </div>
                <div className="grid grid-cols-[1fr_auto] items-end gap-3">
                  <div className="grid gap-2">
                    <Label htmlFor="td-market" className="td-field-label">Market</Label>
                    <Select items={{ eu: "EU · TED", de: "Germany", nordics: "Nordics", uk: "United Kingdom" }} defaultValue="eu">
                      <SelectTrigger id="td-market" className="td-input w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>{[["eu", "EU · TED"], ["de", "Germany"], ["nordics", "Nordics"], ["uk", "United Kingdom"]].map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="td-seg is-tall" role="group" aria-label="Currency">
                    {["EUR", "USD"].map((c) => <button key={c} type="button" aria-pressed={currency === c} onClick={() => setCurrency(c)}>{c}</button>)}
                  </div>
                </div>
              </Win>

              <Win title="choice.tsx">
                <span className="td-label">Contract types</span>
                <div className="td-plans is-stacked" role="group" aria-label="Contract types">
                  {[["Services", "Consulting, IT, operations"], ["Supplies", "Goods and equipment"], ["Works", "Construction and renovation"]].map(([n, note]) => (
                    <button key={n} type="button" role="checkbox" aria-checked={types.includes(n)} className="td-plan"
                      onClick={() => setTypes((ts) => ts.includes(n) ? ts.filter((x) => x !== n) : [...ts, n])}>
                      <span className="td-radio" aria-hidden />
                      <span><b>{n}</b><small>{note}</small></span>
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-3 text-sm"><Checkbox defaultChecked className="td-check" /> Alert me on WhatsApp</label>
                <label className="flex items-center justify-between gap-3 text-sm">Let the agent apply where it can <Switch defaultChecked className="td-switch" /></label>
              </Win>

              <Win title="tabs.tsx" className="td-span-2" status={paused ? "Paused while you look" : "Cycles every 4 seconds · hover to pause"}>
                <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
                  <div className="td-tabs" role="tablist" aria-label="Markets" data-paused={paused || undefined}>
                    {MARKETS.map((m, i) => (
                      <button key={m.id} role="tab" type="button" aria-selected={market === i} onClick={() => setMarket(i)}>
                        {m.name}{m.tag && <Tag>New</Tag>}
                      </button>
                    ))}
                  </div>
                  <div className="td-tabpanel" role="tabpanel" key={mk.id}>
                    <span className="td-muted text-[13px]">{mk.note}</span>
                    <div className="mt-3 flex items-center gap-3 text-[32px] tracking-[-0.02em]"><Px icon="globe" size={30} />{mk.name}</div>
                    <div className="td-prices">
                      {[["Open tenders", mk.open], ["Average value", mk.avg], ["Fit for you", mk.fit]].map(([l, v]) => <div key={l}><span>{l}</span><b>{v}</b></div>)}
                    </div>
                    <TextLink onClick={() => { setView("all"); document.getElementById("patterns")?.scrollIntoView({ behavior: "smooth" }) }}>See matches in {mk.name}</TextLink>
                  </div>
                </div>
              </Win>

              <Win title="status.tsx">
                <div className="grid grid-cols-2 gap-y-2 text-sm">
                  {STAGES.map((s) => <span key={s.id} className="inline-flex items-center gap-2"><i className={cn("td-sq", s.id === "preparing" && "is-blink")} style={{ background: STAGE_COLOR[s.id] }} />{s.name}</span>)}
                </div>
                <div className="flex flex-wrap gap-2"><Tag>New</Tag><Tag tone="ink">EU</Tag><Tag tone="line">Closing</Tag></div>
                <div className="grid gap-1.5">
                  <div className="flex justify-between text-[13px]"><span className="td-muted">Profile complete</span><span className="font-mono">7 / 9</span></div>
                  <Meter value={7} max={9} segments={27} />
                </div>
                <div className="td-bench">
                  {[["Tampere", 86], ["Aarhus", 64]].map(([n, v]) => (
                    <div key={n}><span className="text-[13px]">{n}</span><i style={{ width: `${v}%` }} /><b>{v}<small>% fit</small></b></div>
                  ))}
                </div>
              </Win>

              <Win title="menus.tsx">
                <div className="flex flex-wrap items-center gap-3">
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<Button className="td-btn is-outline" />}>Resources ▾</DropdownMenuTrigger>
                    <DropdownMenuContent className="w-56">
                      {["API docs ↗", "Agent guide ↗", "Changelog", "Status"].map((x) => <DropdownMenuItem key={x} onClick={() => toast(x.replace(" ↗", ""))}>{x}</DropdownMenuItem>)}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Tooltip>
                    <TooltipTrigger render={<Button className="td-btn is-small" onClick={() => toast("Alert sent to WhatsApp")} />}><Px icon="bell" size={16} /> Alert</TooltipTrigger>
                    <TooltipContent>Send this match to WhatsApp</TooltipContent>
                  </Tooltip>
                </div>
                <div className="flex flex-wrap gap-3">
                  <Button className="td-btn is-small" onClick={() => toast.success("Profile saved")}>Toast</Button>
                  <Button className="td-btn is-small" onClick={() => toast.error("Deadline passed for this tender")}>Error</Button>
                  <Button className="td-btn is-small" onClick={() => toast.promise(new Promise((r) => setTimeout(r, 1600)), { loading: "Reading tender documents…", success: "6 requirements found", error: "Could not read documents" })}>Promise</Button>
                </div>
              </Win>

              <Win title="dialogs.tsx" status="Esc keeps what you typed">
                <p className="td-muted !text-[14px]">Dialogs are windows too: grey title bar, ink frame, hard shadow, opened in four steps.</p>
                <div className="flex flex-wrap gap-3">
                  <Button className="td-btn is-primary" onClick={() => setApplying(tender)}>Apply dialog</Button>
                </div>
              </Win>

              <Win title="empty.tsx">
                <div className="td-empty !p-2">
                  <Px icon="doc" size={36} />
                  <b>No saved searches yet</b>
                  <p className="td-muted -mt-2 text-center !text-[13px]">Save a search and the agent watches it for you.</p>
                  <TextLink onClick={() => toast.success("Search saved")}>Save this search</TextLink>
                </div>
              </Win>

              <Win title="code.tsx" className="td-span-2" bodyClassName="!p-0" action={<button className="td-win-action" onClick={() => copy(CODE[lang].lines.join("\n").replace(/<\/?[a-z]>/g, ""), "code")}>Copy</button>} status={<span className="text-[#2f0ac2]">{CODE[lang].file} · API v1</span>}>
                <div className="td-codetabs" role="tablist" aria-label="Language">
                  {(Object.keys(CODE) as (keyof typeof CODE)[]).map((l) => <button key={l} role="tab" type="button" aria-selected={lang === l} onClick={() => setLang(l)}>{l}</button>)}
                </div>
                <pre className="td-code" key={lang}>
                  {CODE[lang].lines.map((l, i) => <div key={i} className={i === CODE[lang].hl ? "is-hl" : undefined} dangerouslySetInnerHTML={{ __html: hl(l) || " " }} />)}
                </pre>
              </Win>
            </div>
          </section>

          {/* patterns */}
          <section id="patterns" className="td-section">
            <div className="td-section-head">
              <div>
                <span className="td-label">03 · Patterns</span>
                <Reveal lines={["Parts, put together"]} className="td-h2" />
                <p className="td-muted mt-4 max-w-xl">The product flow on example data: pick a tender, check what it takes, apply, then track the deal.</p>
              </div>
            </div>

            <span className="td-label mb-4">Tender list · view picker</span>
            <Win title={`Tenders (${shown.length})`} status="Example data. Values in euro, deadlines in days from today.">
              <div className="td-plans is-band" role="radiogroup" aria-label="View">
                {VIEWS.map((v) => (
                  <button key={v.id} type="button" role="radio" aria-checked={view === v.id} className="td-plan" onClick={() => setView(v.id)}>
                    <span className="td-radio" aria-hidden /><span><b>{v.name}</b><small>{v.note}</small></span>
                  </button>
                ))}
              </div>
              <div className="td-plan-copy" key={view}><h3>{VIEW_COPY[view][0]}</h3><p>{VIEW_COPY[view][1]}</p></div>
              <div className="overflow-x-auto">
                <table className="td-table">
                  <thead><tr><th className="w-14" /><th>Tender</th><th data-on={col === "fit" || undefined}>Fit</th><th>Value</th><th data-on={col === "deadline" || undefined}>Deadline</th><th /></tr></thead>
                  <tbody>
                    {shown.map((t) => {
                      const applied = appliedTitles.has(t.title)
                      return (
                        <tr key={t.id} data-selected={selected === t.id || undefined} onClick={() => setSelected(t.id)} className="cursor-pointer">
                          <td><Px icon="doc" size={26} /></td>
                          <td><b>{t.title}</b><small>{t.buyer} · {t.country} · {t.type}</small></td>
                          <td data-on={col === "fit" || undefined}><Meter value={t.fit} max={100} segments={10} /><small className="font-mono">{t.fit}%</small></td>
                          <td className="font-mono text-[14px]">{eur(t.value)}</td>
                          <td data-on={col === "deadline" || undefined}><b className={cn("td-price", t.days <= 14 && "!text-[#ff3b30]")}>{t.days} days</b></td>
                          <td className="text-right">
                            <Button className="td-btn is-small" disabled={applied} onClick={(e) => { e.stopPropagation(); setSelected(t.id); setApplying(t) }}>{applied ? "Applied" : "Apply"}</Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Win>

            <div className="mt-14 grid gap-8 lg:grid-cols-[1.25fr_1fr]">
              <div className="grid content-start gap-4"><span className="td-label">Requirements · met, likely, hard</span>
                <Win title={`requirements · ${tender.buyer}`} status={`${counts.met} met · ${counts.likely} likely · ${counts.hard} hard`}>
                  <div>
                    <div className="text-[21px] tracking-[-0.015em]">{tender.title}</div>
                    <div className="mt-3 flex items-center gap-3"><Meter value={counts.met} max={tender.reqs.length} segments={tender.reqs.length * 4} /><span className="font-mono text-[12px]">{counts.met} / {tender.reqs.length} met</span></div>
                  </div>
                  <ul className="td-reqs">
                    {tender.reqs.map((r) => (
                      <li key={r.name}>
                        <i className="td-sq" style={{ background: STATE[r.state].color }} />
                        <div><b>{r.name}</b><small>{r.note}</small></div>
                        {r.state === "met"
                          ? <span className="td-label !text-[#34c759]">Met</span>
                          : <Button className="td-btn is-small" disabled={helping === r.name} onClick={() => help(r)}>{helping === r.name ? <Starburst /> : "Get help"}</Button>}
                      </li>
                    ))}
                  </ul>
                </Win>
              </div>

              <div className="grid content-start gap-4"><span className="td-label">Metrics · stepped chart</span>
                <Win title="pipeline.log" status="Matches and applications per week">
                  <div className="td-stats">
                    <div><span>Matches</span><b>{WEEKS.reduce((a, w) => a + w.matches, 0)}</b></div>
                    <div><span>Applied</span><b>{deals.length}</b></div>
                    <div><span>Win rate</span><b>{Math.round((deals.filter((d) => d.stage === "won").length / Math.max(1, deals.filter((d) => d.stage === "won" || d.stage === "lost").length)) * 100)}<small>%</small></b></div>
                  </div>
                  <ChartContainer config={chartConfig} className="aspect-auto h-44 w-full">
                    <AreaChart data={WEEKS} margin={{ left: 0, right: 0, top: 6 }}>
                      <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="#e7e7e7" />
                      <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={(i) => `W${i + 38}`} minTickGap={24} />
                      <YAxis tickLine={false} axisLine={false} width={28} />
                      <ChartTooltip cursor={{ stroke: "#000114", strokeDasharray: "2 2" }} content={<ChartTooltipContent indicator="line" labelFormatter={(_, x) => `Week ${Number(x?.[0]?.payload?.t ?? 0) + 38}`} />} />
                      <Area dataKey="matches" type="step" stroke="#2f0ac2" fill="#2f0ac2" fillOpacity={0.1} strokeWidth={1.5} isAnimationActive={false} />
                      <Area dataKey="applied" type="step" stroke="#6244f2" fill="#c0baff" fillOpacity={0.5} strokeWidth={1} isAnimationActive={false} />
                    </AreaChart>
                  </ChartContainer>
                </Win>
              </div>
            </div>

            <div className="mt-14 grid gap-4">
              <span className="td-label">Deal board · lead window while the agent works</span>
              <Win lead={working} title={<>Deals ({deals.length}){working && <span className="ml-2 font-mono text-[11px] uppercase tracking-[.06em]">agent working…</span>}</>} status="Lost deals stay visible">
                {deals.length === 0 ? (
                  <div className="td-empty"><Px icon="doc" size={36} /><b>No deals yet</b><p className="td-muted -mt-2 !text-[13px]">Apply to a tender and it shows up here.</p></div>
                ) : (
                  <div className="td-board">
                    {STAGES.map((s) => {
                      const list = deals.filter((d) => d.stage === s.id)
                      return (
                        <div key={s.id} className="td-col">
                          <div className="td-col-head"><i className="td-sq" style={{ background: STAGE_COLOR[s.id] }} />{s.name}<span className="font-mono">{list.length}</span></div>
                          {list.map((d) => (
                            <div key={d.id} className={cn("td-card", d.stage === "lost" && "is-lost", d.stage === "preparing" && "is-new")}>
                              <div className="flex items-start justify-between gap-2">
                                <b>{d.title}</b>
                                <DropdownMenu>
                                  <DropdownMenuTrigger render={<button type="button" className="td-icon-btn" aria-label={`Actions for ${d.title}`} />}><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-40">
                                    {STAGES.filter((x) => x.id !== d.stage).map((x) => <DropdownMenuItem key={x.id} onClick={() => move(d.id, x.id)}>Move to {x.name}</DropdownMenuItem>)}
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem variant="destructive" onClick={() => { setDeals((ds) => ds.filter((x) => x.id !== d.id)); toast(`${d.title} removed`, { action: { label: "Undo", onClick: () => setDeals((ds) => [d, ...ds]) } }) }}>Remove</DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                              <small>{d.buyer}</small>
                              <div className="mt-3 flex items-center justify-between font-mono text-[12px]"><span>{eur(d.value)}</span><span>{d.stage === "preparing" ? <Starburst /> : `${d.chance}%`}</span></div>
                              <Meter value={d.chance} max={100} segments={20} />
                            </div>
                          ))}
                        </div>
                      )
                    })}
                  </div>
                )}
              </Win>
            </div>
          </section>
        </main>

        <footer className="td-container td-foot">
          <span>Tendora design system · v0.1</span>
          <span className="font-mono">shadcn/ui · Base UI · Tailwind v4 · Recharts · Sonner</span>
        </footer>
      </div>

      <Dialog open={!!applying} onOpenChange={(o) => { if (!o) setApplying(null) }}>
        <DialogContent className="sm:max-w-md">
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (confirmed) apply() }}>
            <DialogHeader>
              <DialogTitle>Apply to {applying?.buyer}</DialogTitle>
              <DialogDescription>{applying?.title}. The agent prepares the documents and submits where the portal allows it.</DialogDescription>
            </DialogHeader>
            {applying && (
              <div className="flex items-center justify-between border border-[#e7e7e7] px-3 py-2.5 text-sm">
                <span>{applying.reqs.filter((r) => r.state === "met").length} of {applying.reqs.length} requirements met</span>
                <span className="font-mono text-[12px]">{eur(applying.value)} · {applying.days} days</span>
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="td-contact">Contact person</Label>
              <Input id="td-contact" placeholder="Name and email" value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="off" />
            </div>
            <label className="flex items-start gap-3 text-sm"><Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(!!v)} className="td-check mt-0.5" /> Our company profile and documents are up to date</label>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" disabled={!confirmed} className="bg-[#2f0ac2] text-white hover:bg-[#6244f2]">Apply</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  )
}
