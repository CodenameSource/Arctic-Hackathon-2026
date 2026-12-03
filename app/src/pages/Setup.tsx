import { useEffect } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { loggedIn, loginEmail, logout } from "../api"
import { Win } from "../ds"
import { useStore } from "../store"
import { setupPrompt } from "./Start"

/** Logged in, but no company for this email yet: the prompt for their agent. The workspace opens by itself once the agent has signed up. */
export default function Setup() {
  const { reload } = useStore()
  const email = loginEmail()
  const prompt = setupPrompt(email)
  useEffect(() => {
    const t = window.setInterval(() => loggedIn() && void reload(), 5000)
    return () => window.clearInterval(t)
  }, [reload])
  const copy = () => { navigator.clipboard?.writeText(prompt).catch(() => {}); toast.success("Prompt copied. Paste it into your agent.") }

  return (
    <section className="ap-section ap-setup">
      <div className="grid gap-2">
        <span className="td-label">Welcome</span>
        <h1 className="ap-h1">Set up your company</h1>
        <p className="td-muted !text-[15px]">Your agent creates the account for {email ?? "your email"} and fills the profile from your files. This page opens your workspace as soon as it's done.</p>
      </div>
      <Win title="prompt.md" action={<button className="td-win-action" onClick={copy}>Copy</button>} status="Paste it into Claude, ChatGPT, Codex or any agent that can call an API">
        <pre className="ap-prompt">{prompt}</pre>
      </Win>
      <div className="flex flex-wrap items-center gap-4">
        <Button className="td-btn is-primary" onClick={copy}>Copy prompt for your agent</Button>
        <button type="button" className="td-link" onClick={logout}>Use another email</button>
      </div>
    </section>
  )
}
