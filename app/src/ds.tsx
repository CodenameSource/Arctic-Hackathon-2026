/* Design system primitives, taken from design/src/CrispyTenders.tsx. Keep them in sync. */
import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import world from "./world.json"
import { CA, CH, DE, DK, EU, FI, FR, GB, NO, SE, US } from "country-flag-icons/react/3x2"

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
  mark: ["#######", "#######", "...#...", "...#...", "...#...", "..+++..", "..+++.."],
  doc: ["#######.", "#.....##", "#.+++..#", "#......#", "#.++++.#", "#......#", "#.++++.#", "#......#", "########"],
  cert: ["..####..", ".#++++#.", "#++##++#", "#+#..#+#", "#++##++#", ".#++++#.", "..#..#..", ".#....#."],
  globe: ["...######...", "..#.+..+.#..", ".#++.++.++#.", "#..+.++.+..#", "#++++++++++#", "#..+.++.+..#", ".#++.++.++#.", "..#.+..+.#..", "...######..."],
  terminal: ["############", "#++++++++++#", "############", "#..........#", "#.#........#", "#..#.......#", "#.#...###..#", "#..........#", "############"],
  bell: [".....##.....", "....####....", "...#++++#...", "..#++++++#..", "..#++++++#..", ".#++++++++#.", "############", ".....##....."],
  stack: ["...oooooo...", "..oooooooo..", ".++++++++++.", "..++++++++..", ".##########.", "..########..", "...######..."],
  key: ["..####......", ".#++++#.....", "#++..++#####", "#++..++#+#+#", ".#++++#.....", "..####......"],
  gear: [".....##.....", "..#..##..#..", ".##########.", "..###..###..", "..##....##..", "####....####", "####....####", "..##....##..", "..###..###..", ".##########.", "..#..##..#..", ".....##....."],
  chat: ["##########", "#++++++++#", "#+##+##++#", "#++++++++#", "##########", "..##......", ".#........"],
  folder: ["####.......", "#..#######.", "#.........#", "#+++++++++#", "#.........#", "#.........#", "#.........#", "###########"],
}
export type IconName = keyof typeof ICONS
const INK = { "#": "#000114", "+": "#f25410", o: "#ffab80" } as const
// Icons in the UI are ink and greys; only the logo keeps the orange.
const MUTED = { "#": "#000114", "+": "#4d4d4d", o: "#a1a1a1" } as const
export function Px({ icon, size = 28, accent }: { icon: IconName; size?: number; accent?: boolean }) {
  const rows = ICONS[icon]
  const w = rows[0].length, h = rows.length
  return (
    <svg aria-hidden width={size} height={(size * h) / w} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges">
      {rows.flatMap((row, y) => [...row].map((c, x) => c in INK ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={(icon === "mark" || accent ? INK : MUTED)[c as keyof typeof INK]} /> : null))}
    </svg>
  )
}

export function Win({ title, action, lead, status, className, bodyClassName, children }: {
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

/** Where a page sits: each step but the last links back up. The last one is the page itself. */
export function Crumbs({ trail }: { trail: [label: string, href?: string][] }) {
  return (
    <nav className="ap-crumbs" aria-label="Breadcrumb">
      <ol>
        {trail.map(([label, href], i) => (
          <li key={i}>{href && i < trail.length - 1 ? <a href={href}>{label}</a> : <span aria-current="page">{label}</span>}</li>
        ))}
      </ol>
    </nav>
  )
}
export const TextLink = ({ children, onClick, href }: { children: React.ReactNode; onClick?: () => void; href?: string }) =>
  href
    ? <a href={href} className="td-link">{children}<span aria-hidden className="td-arrow">→</span></a>
    : <button type="button" onClick={onClick} className="td-link">{children}<span aria-hidden className="td-arrow">→</span></button>

export const Starburst = () => (
  <svg aria-hidden viewBox="0 0 20 20" className="td-starburst">
    {Array.from({ length: 8 }, (_, i) => <rect key={i} x="9" y="1" width="2" height="5" fill="currentColor" opacity={0.25 + (i / 8) * 0.75} transform={`rotate(${i * 45} 10 10)`} />)}
  </svg>
)

export const Tag = ({ children, tone = "new" }: { children: React.ReactNode; tone?: "new" | "ink" | "line" }) =>
  <span className={cn("td-tag", `is-${tone}`)}>{children}</span>

export const Meter = ({ value, max, segments = 24 }: { value: number; max: number; segments?: number }) => (
  <span className="td-meter" aria-label={`${value} of ${max}`}>
    {Array.from({ length: segments }, (_, i) => <i key={i} data-on={i < Math.round((value / max) * segments) || undefined} />)}
  </span>
)

/** Fit as five pixel squares. */
export const Fit = ({ value }: { value: number }) => (
  <span className="ap-fit" aria-label={`Fit ${value} of 5`}>
    {Array.from({ length: 5 }, (_, i) => <i key={i} data-on={i < value || undefined} />)}
  </span>
)

export const Sq = ({ color, blink }: { color: string; blink?: boolean }) =>
  <i className={cn("td-sq", blink && "is-blink")} style={{ background: color }} />

export function PixelField({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    const cell = 12, gap = 3
    const shades = ["#ffd0b8", "#ffab80", "#ff7a3d", "#f25410"]
    let cells: { x: number; y: number; c: string; o: boolean }[] = []
    let seed = 7
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280
    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      for (const p of cells) {
        if (p.o) { ctx.strokeStyle = "#ff7a3d"; ctx.lineWidth = 1; ctx.strokeRect(p.x + 0.5, p.y + 0.5, cell - 1, cell - 1) }
        else { ctx.fillStyle = p.c; ctx.fillRect(p.x, p.y, cell, cell) }
      }
    }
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
  return <canvas ref={ref} aria-hidden className={cn("td-field", className)} />
}

/** Dotted world map. Pins are market ids from world.json; size grows with matches. */
export function WorldMap({ pins, active, onPick }: {
  pins: { id: string; name: string; matches: number }[]; active: string | null; onPick: (id: string | null) => void
}) {
  const at = world.pins as Record<string, number[]>
  return (
    <svg className="ap-map" viewBox={`-1 -1 ${world.w + 2} ${world.h + 2}`} role="img" aria-label="Markets we watch">
      {world.points.map(([x, y], i) => <rect key={i} x={x - 0.3} y={y - 0.3} width={0.6} height={0.6} fill="#c9c9cf" />)}
      {pins.map((p) => {
        const [x, y] = at[p.id]
        const on = active === p.id
        const s = p.matches ? 1 + p.matches * 0.25 : 0.8
        return (
          <g key={p.id} className="ap-pin" data-on={on || undefined} data-empty={!p.matches || undefined}
            onClick={() => onPick(on ? null : p.id)} role="button" tabIndex={0} aria-label={`${p.name}: ${p.matches} matches`}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(on ? null : p.id) } }}>
            <rect className="ap-pin-hit" x={x - s / 2 - 0.45} y={y - s / 2 - 0.45} width={s + 0.9} height={s + 0.9} />
            {p.matches > 0 && <rect className="ap-pin-ring" x={x - s / 2 - 0.45} y={y - s / 2 - 0.45} width={s + 0.9} height={s + 0.9} />}
            <rect x={x - s / 2} y={y - s / 2} width={s} height={s} />
          </g>
        )
      })}
    </svg>
  )
}

/** Our WhatsApp number (digits) and a wa.me link that opens a chat with it, text prefilled. */
export const WHATSAPP_NUMBER = import.meta.env.VITE_WHATSAPP_NUMBER || "15552044034"
export const waLink = (text?: string) => `https://wa.me/${WHATSAPP_NUMBER}${text ? `?text=${encodeURIComponent(text)}` : ""}`

/** The WhatsApp glyph, so people see "WhatsApp" before they read it. */
export const WhatsAppLogo = ({ size = 20, color = "#25d366" }: { size?: number; color?: string }) => (
  <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill={color} className="flex-none">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
  </svg>
)

const FLAGS = { EU, DE, FR, CH, UK: GB, US, CA, DK, FI, SE, NO } as const
const MARKET_FLAGS: Record<string, (keyof typeof FLAGS)[]> = { eu: ["EU"], de: ["DE"], fr: ["FR"], ch: ["CH"], uk: ["UK"], us: ["US"], ca: ["CA"], nordics: ["FI", "SE", "DK", "NO"] }
/** A country's flag: people spot the country before they read the code. */
export function Flag({ code }: { code: string }) {
  const F = FLAGS[code as keyof typeof FLAGS]
  return F ? <F aria-hidden className="ap-flag" /> : null
}
export const MarketFlags = ({ market }: { market: string }) =>
  <span className="ap-flags">{(MARKET_FLAGS[market] ?? []).map((c) => <Flag key={c} code={c} />)}</span>
