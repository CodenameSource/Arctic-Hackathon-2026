/* The Crispy Tenders API (api/), same origin in dev (vite mounts it), VITE_API_URL elsewhere.
   Login: the magic link lands here with #access_token=…; the Supabase session is the bearer. */
import { toast } from "sonner"
const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "")
const KEY = "tendora.session"
type Session = { access_token: string; refresh_token: string; expires_at: number }

export const apiBase = () => BASE || window.location.origin
export const filePath = (path: string) => `/v1/files/${path.split("/").map(encodeURIComponent).join("/")}`

/** Takes the session out of a magic-link redirect, once, before the router reads the hash. */
export function takeLoginFromUrl() {
  const h = new URLSearchParams(window.location.hash.slice(1))
  if (h.get("access_token") && h.get("refresh_token")) {
    save({ access_token: h.get("access_token")!, refresh_token: h.get("refresh_token")!, expires_at: Number(h.get("expires_at")) || 0 })
    history.replaceState(null, "", window.location.pathname + window.location.search + "#/")
  } else if (h.get("error_description")) {
    sessionStorage.setItem("tendora.loginError", h.get("error_description")!)
    history.replaceState(null, "", window.location.pathname + "#/start")
  }
}

/** Back from CREEM checkout (?checkout=returned, no hash): to the page the user left. */
export function takeCheckoutReturn() {
  if (new URLSearchParams(window.location.search).has("checkout") && !window.location.hash)
    history.replaceState(null, "", window.location.pathname + window.location.search + "#" + (sessionStorage.getItem("ct.back") ?? "/settings"))
}

const load = (): Session | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? "null") } catch { return null } }
const save = (s: Session) => localStorage.setItem(KEY, JSON.stringify(s))
export const loggedIn = () => !!load()
/** The email of the logged-in person, from the session token. */
export function loginEmail(): string | null {
  try { return JSON.parse(atob(load()!.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email ?? null } catch { return null }
}
export function logout() { localStorage.removeItem(KEY); window.location.hash = "/start"; window.location.reload() }

export class ApiError extends Error {
  status: number; code: string
  constructor(status: number, code: string, message: string) { super(message); this.status = status; this.code = code }
}

let refreshing: Promise<Session | null> | null = null
async function refresh(s: Session): Promise<Session | null> {
  refreshing ??= fetch(`${BASE}/v1/session/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refresh_token: s.refresh_token }) })
    .then(async (r) => { if (!r.ok) return null; const n = await r.json() as Session; save(n); return n })
    .catch(() => null)
    .finally(() => { refreshing = null })
  return refreshing
}

/** JSON in and out; text for text/* answers. A 401 refreshes the session once, then sends you to the login. */
export async function api<T = any>(path: string, init: { method?: string; json?: unknown; body?: BodyInit; headers?: Record<string, string> } = {}): Promise<T> {
  let s = load()
  if (s && s.expires_at && s.expires_at * 1000 < Date.now() + 30_000) s = await refresh(s)
  const send = (t?: Session | null) => fetch(BASE + path, {
    method: init.method ?? (init.json !== undefined || init.body ? "POST" : "GET"),
    headers: { ...(t ? { authorization: `Bearer ${t.access_token}` } : {}), ...(init.json !== undefined ? { "content-type": "application/json" } : {}), ...init.headers },
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
  })
  let r = await send(s)
  if (r.status === 401 && s) { s = await refresh(s); if (s) r = await send(s) }
  if (r.status === 401 && path !== "/v1/login") { localStorage.removeItem(KEY); window.location.hash = "/start" }
  if (r.status === 402) window.dispatchEvent(new Event("paywall")) // the store opens the plan dialog
  if (r.status === 204) return undefined as T
  const text = await r.text()
  const body = (() => { try { return JSON.parse(text) } catch { return text } })()
  if (!r.ok) throw new ApiError(r.status, body?.error?.code ?? "error", body?.error?.message ?? `Request failed (${r.status})`)
  return body as T
}

/** One chat turn with the org agent; the reply as a toast. */
export function askAgent(text: string, loading: string) {
  const turn = api<{ reply: string }>("/v1/agent/chat", { json: { text } })
  toast.promise(turn, {
    loading,
    success: (r) => r.reply.length > 220 ? r.reply.slice(0, 220) + "…" : r.reply || "Done",
    error: (e) => e instanceof ApiError && e.code === "agent_offline" ? "The agent is not connected yet. Ask it on WhatsApp or in your own agent." : e.message,
  })
  return turn
}
