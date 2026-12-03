/* Design system primitives, taken from design/src/Tendora.tsx. Keep them in sync. */
import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import world from "./world.json"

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
  key: ["..####......", ".#++++#.....", "#++..++#####", "#++..++#+#+#", ".#++++#.....", "..####......"],
  chat: ["##########", "#++++++++#", "#+##+##++#", "#++++++++#", "##########", "..##......", ".#........"],
}
export type IconName = keyof typeof ICONS
const INK = { "#": "#000114", "+": "#2f0ac2", o: "#9c93ff" } as const
export function Px({ icon, size = 28 }: { icon: IconName; size?: number }) {
  const rows = ICONS[icon]
  const w = rows[0].length, h = rows.length
  return (
    <svg aria-hidden width={size} height={(size * h) / w} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges">
      {rows.flatMap((row, y) => [...row].map((c, x) => c in INK ? <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill={INK[c as keyof typeof INK]} /> : null))}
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
            {p.matches > 0 && <rect className="ap-pin-ring" x={x - s / 2 - 0.45} y={y - s / 2 - 0.45} width={s + 0.9} height={s + 0.9} />}
            <rect x={x - s / 2} y={y - s / 2} width={s} height={s} />
          </g>
        )
      })}
    </svg>
  )
}
