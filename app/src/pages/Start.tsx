import claude from "../brands/claude.svg"
import codex from "../brands/codex.svg"
import openai from "../brands/openai.svg"
import { useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, apiBase, loggedIn } from "../api"
import { PixelField, Px, TextLink, WhatsAppLogo, Win } from "../ds"

/** The prompt a CEO pastes into their agent; with their login email once we know it. */
export const setupPrompt = (email?: string | null) => `Set up my company on Crispy Tenders so it can find public tenders we can win.
Follow ${apiBase()}/setup.md?via=start step by step.${email ? `\nSign up with my email ${email}.` : ""}`
const PROMPT = setupPrompt()

const AGENTS = [["Claude", claude], ["ChatGPT", openai], ["Codex", codex]] as const

const STEPS = [
  ["01", "Paste the prompt", "Into Claude, ChatGPT, Codex or any agent that knows your company.",
    <span className="ap-step-art">{AGENTS.map(([name, src]) => <img key={name} src={src} alt={name} title={name} />)}</span>],
  ["02", "Your agent sets you up", "It creates the account and fills your profile from your files. You approve each part.",
    <span className="ap-step-art"><Px icon="doc" size={28} /></span>],
  ["03", "We find what you can win", "Tenders worldwide, what each one requires, and the paperwork. Chat with your agent on WhatsApp.",
    <span className="ap-step-art"><Px icon="globe" size={30} /><WhatsAppLogo size={30} /></span>],
] as const

export default function Start() {
  const emailInput = useRef<HTMLInputElement>(null)
  const [email, setEmail] = useState("")
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(() => { const e = sessionStorage.getItem("tendora.loginError"); sessionStorage.removeItem("tendora.loginError"); return e ? `${e}. Request a new link.` : "" })
  const toLogin = () => {
    emailInput.current?.focus({ preventScroll: true })
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    document.getElementById("login")?.scrollIntoView({ behavior: reducedMotion ? "instant" : "smooth" })
  }
  const send = async () => {
    setSending(true); setError("")
    try { await api("/v1/login", { json: { email: email.trim() } }); setSent(true) }
    catch (e) { setError(e instanceof Error ? e.message : "Could not send the link. Try again.") }
    finally { setSending(false) }
  }
  const copy = () => { navigator.clipboard?.writeText(PROMPT).catch(() => {}); toast.success("Prompt copied. Paste it into your agent.") }

  return (
    <div className="td">
      <header className="td-nav">
        <div className="td-container td-nav-inner">
          <a href="#/start" className="td-logo"><Px icon="mark" size={22} /><span>Crispy Tenders</span></a>
          <div className="td-nav-right ml-auto">
            {loggedIn() ? <a href="#/" className="td-link">Open workspace</a> : <button type="button" onClick={toLogin} className="td-link">Log in</button>}
          </div>
        </div>
      </header>

      <main className="td-frame">
        <section className="ap-hero">
          <div className="ap-hero-copy">
            <span className="td-label">Public tenders · worldwide</span>
            <h1 className="td-h1">Win public contracts<br />in any country.</h1>
            <p className="td-muted">We watch tender portals worldwide, tell you which ones you can win, what each one requires, and do the paperwork with you.</p>
            <div className="flex flex-wrap items-center gap-4">
              <Button className="td-btn is-primary" onClick={copy}>Copy prompt for your agent</Button>
              <TextLink onClick={toLogin}>Log in with email</TextLink>
            </div>
          </div>
          <Win title="prompt.md" action={<button className="td-win-action" onClick={copy}>Copy</button>} status="Works with any agent that can browse and call an API">
            <pre className="ap-prompt">{PROMPT}</pre>
          </Win>
        </section>

        <section className="ap-field-band" aria-hidden><PixelField /></section>

        <section className="ap-steps">
          {STEPS.map(([n, title, text, art]) => (
            <div key={n}>
              {art}
              <span className="td-label">{n}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </section>

        <section id="login" className="ap-login">
          <Win title="login" status={sent ? "The link works once and expires in 1 hour" : "No password. We email you a link."}>
            {sent ? (
              <div className="td-empty !py-6">
                <Px icon="doc" size={36} />
                <b>Check your inbox</b>
                <p className="td-muted -mt-2 text-center !text-[14px]">If {email} has a Crispy Tenders account, a login link is on its way.</p>
                <TextLink onClick={() => setSent(false)}>Use another email</TextLink>
              </div>
            ) : (
              <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (email.includes("@") && !sending) void send() }}>
                <div className="grid gap-2">
                  <Label htmlFor="ap-email" className="td-field-label">Work email</Label>
                  <Input ref={emailInput} id="ap-email" type="email" required placeholder="ceo@company.com" value={email} onChange={(e) => setEmail(e.target.value)} className="td-input" />
                </div>
                {error && <p className="text-sm text-[#f25410]" role="alert">{error}</p>}
                <Button type="submit" disabled={sending} className="td-btn is-primary w-full">{sending ? "Sending…" : "Send login link"}</Button>
                <p className="td-muted !text-[13px]">Use the email your agent signed up with. Agents use an API key instead.</p>
              </form>
            )}
          </Win>
        </section>
      </main>

      <footer className="td-container td-foot">
        <span>Crispy Tenders</span>
        {loggedIn() && <a href="#/" className="font-mono">Open your workspace →</a>}
      </footer>
    </div>
  )
}
