/* Scripted demo for the pitch slides. Loaded only with ?demo in the URL: the parent page sends
   { tendoraDemo: "step", n } and gets "running" / "done" / "failed" back. A pixel cursor shows each click. */
import { loggedIn } from "./api"
import { go } from "./tenders"

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function find<T extends Element = HTMLElement>(test: () => T | null | undefined, timeout = 5000): Promise<T> {
  const end = Date.now() + timeout
  for (;;) {
    const el = test()
    if (el) return el
    if (Date.now() > end) throw new Error("demo: element not found")
    await sleep(80)
  }
}
const $ = (sel: string) => document.querySelector<HTMLElement>(sel)
const byText = (sel: string, text: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === text)

const ARROW = ["#.........", "##........", "#+#.......", "#++#......", "#+++#.....", "#++++#....", "#+++++#...", "#++++++#..", "#+++++++#.",
  "#++++#####", "#++#+#....", "#+#.#+#...", "##..#+#...", "#....#+#..", ".....#+#..", "......##.."]
const CURSOR = `<svg width="20" height="32" viewBox="0 0 10 16" shape-rendering="crispEdges" aria-hidden>${ARROW.flatMap((row, y) =>
  [...row].map((c, x) => c === "." ? "" : `<rect x="${x}" y="${y}" width="1" height="1" fill="${c === "#" ? "#000114" : "#fff"}"/>`)).join("")}</svg>`

function cursor() {
  let el = document.getElementById("td-demo-cursor")
  if (el) return el
  const style = document.createElement("style")
  style.textContent = `
#td-demo-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none; transform: translate(50vw, 110vh); transition: transform .42s steps(7, end); }
#td-demo-cursor::after { content: ""; position: absolute; left: -9px; top: -9px; width: 18px; height: 18px; border: 2px solid #f25410; opacity: 0; }
#td-demo-cursor.is-click::after { animation: td-demo-click .36s steps(3, end); }
@keyframes td-demo-click { 0% { opacity: 1; transform: scale(.4); } 100% { opacity: 0; transform: scale(2); } }
.td-demo-focus { outline: 2px solid #f25410 !important; outline-offset: 4px; transition: outline-color .2s steps(2, end); }`
  document.head.append(style)
  el = Object.assign(document.createElement("div"), { id: "td-demo-cursor", innerHTML: CURSOR })
  document.body.append(el)
  return el
}

async function point(el: Element, hold = 500) {
  el.scrollIntoView({ behavior: "smooth", block: "center" })
  await sleep(450)
  const r = el.getBoundingClientRect()
  cursor().style.transform = `translate(${Math.round(r.left + Math.min(r.width / 2, 120))}px, ${Math.round(r.top + r.height / 2)}px)`
  await sleep(450 + hold)
}
async function click(el: HTMLElement) {
  await point(el, 150)
  const c = cursor()
  c.classList.remove("is-click"); void c.offsetWidth; c.classList.add("is-click")
  el.click()
  await sleep(350)
}
async function focus(el: Element, ms = 1400) {
  await point(el, 0)
  el.classList.add("td-demo-focus")
  await sleep(ms)
  el.classList.remove("td-demo-focus")
}
async function type(input: HTMLInputElement, text: string) {
  await click(input)
  // React tracks the value through the native setter, so set it there and announce each keystroke
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
  for (let i = 1; i <= text.length; i++) {
    set.call(input, text.slice(0, i))
    input.dispatchEvent(new Event("input", { bubbles: true }))
    await sleep(45)
  }
}
async function route(path: string, ready: string) {
  go(path)
  return find(() => $(ready))
}

// works on whatever the workspace holds: the first open tender, its first task the agent can do itself
let tenderId = ""
const STEPS: (() => Promise<void>)[] = [
  async () => {
    await route("/start", ".ap-hero")
    await focus(await find(() => $(".ap-prompt")), 1200)
    await click(await find(() => byText("button", "Copy prompt for your agent")))
    await sleep(900)
  },
  async () => {
    await route("/", ".ap-tenders")
    await focus(await find(() => $(".ap-h1")), 900)
    await focus(await find(() => $(".ap-log")), 1300)
    await focus(await find(() => $(".ap-tenders tbody tr")), 1000)
  },
  async () => {
    const link = await find(() => $('.ap-tenders tbody tr:not(.is-closed) a[href^="#/tenders/"]') ?? $('.ap-tenders a[href^="#/tenders/"]'))
    tenderId = link.getAttribute("href")!.slice("#/tenders/".length)
    await click(link)
    await focus(await find(() => $(".tender-summary")), 1400)
    await focus(await find(() => $(".ap-reqs")), 1600)
  },
  async () => {
    const task = $(".ap-reqs .is-go:not(:disabled)")
    if (task) { await click(task); await sleep(2000) }
    else await focus(await find(() => $(".ap-reqs")), 1200)
  },
  async () => {
    const apply = byText("button", "Apply")
    if (!apply) { await focus(await find(() => byText("button", "Open deal board")), 1200); return }
    await click(apply)
    const dialog = await find(() => $('[role="dialog"]'))
    await type(await find(() => dialog.querySelector<HTMLInputElement>("#ap-contact")), "Aino Virtanen, bid lead")
    await click(await find(() => dialog.querySelector<HTMLElement>('[role="checkbox"]')))
    await click(await find(() => byText("button", "Start application", dialog)))
    await sleep(1000)
  },
  async () => {
    await click(await find(() => $('.ap-side a[href="#/deals"]') ?? $('a[href="#/deals"]')))
    const card = await find(() => [...document.querySelectorAll<HTMLElement>(".ap-card")]
      .find((c) => !tenderId || c.querySelector(`a[href="#/tenders/${tenderId}"]`)))
    await focus(card, 3400)
  },
]

const parent = window.parent
if (parent !== window) {
  let busy = false
  window.addEventListener("message", async (e) => {
    if (e.source !== parent || e.data?.tendoraDemo !== "step" || busy) return
    const n = Number(e.data.n)
    if (!STEPS[n]) return
    busy = true
    parent.postMessage({ tendoraDemo: "running", n }, e.origin)
    try { await STEPS[n](); parent.postMessage({ tendoraDemo: "done", n }, e.origin) }
    catch { parent.postMessage({ tendoraDemo: "failed", n }, e.origin) }
    busy = false
  })
  // keys pressed inside the frame still move the slides
  window.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement
    if (t.closest("input, textarea, [contenteditable]")) return
    if (["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "PageDown", "PageUp", "Enter"].includes(e.key) && !t.closest("button, a, [role=checkbox]")) {
      e.preventDefault()
      parent.postMessage({ tendoraDemo: "key", key: e.key }, "*")
    }
  })
  parent.postMessage({ tendoraDemo: "ready", steps: STEPS.length, loggedIn: loggedIn() }, "*")
}
