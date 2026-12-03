import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import QRCode from "qrcode"
import claude from "../brands/claude.svg"
import { Px, Starburst, Win, WhatsAppLogo, waLink } from "../ds"
import BillingSettings from "./BillingSettings"

type Key = { id: string; name: string; created: string; used: string }

export default function Settings() {
  const [keys, setKeys] = useState<Key[]>([
    { id: "k1", name: "Claude Code · CEO laptop", created: "3 Dec", used: "2 min ago" },
    { id: "k2", name: "WhatsApp bridge", created: "3 Dec", used: "1 h ago" },
  ])
  const [naming, setNaming] = useState(false)
  const [keyName, setKeyName] = useState("")
  const [secret, setSecret] = useState<string | null>(null)

  const create = () => {
    const name = keyName.trim() || "New agent"
    setKeys((ks) => [{ id: `k${Date.now()}`, name, created: "Today", used: "Never" }, ...ks])
    setSecret(`td_live_${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`)
    setKeyName("")
  }

  return (
    <>
      <section className="ap-head">
        <div>
          <span className="td-label">Settings</span>
          <h1 className="ap-h1">Account</h1>
        </div>
      </section>

      <section className="ap-section ap-settings">
        <Win title="plan" status="Checkout by CREEM · Test mode">
          <div><b className="text-[21px] font-normal tracking-[-0.015em]">Tendora</b><p className="td-muted !text-[14px]">All markets, unlimited tenders, WhatsApp alerts</p></div>
          <BillingSettings />
        </Win>

        <WhatsAppCard />

        <Win title="api-keys" className="ap-span-2" action={<button className="td-win-action" onClick={() => setNaming(true)}>New key</button>}>
          <ul className="ap-list">
            {keys.map((k) => (
              <li key={k.id}>
                <span className="inline-flex items-center gap-3">{/claude/i.test(k.name) ? <img src={claude} alt="" className="size-5" /> : /whatsapp/i.test(k.name) ? <WhatsAppLogo size={20} /> : <Px icon="key" size={20} />}<span><b>{k.name}</b><small>Created {k.created} · used {k.used}</small></span></span>
                <Button className="td-btn is-small" onClick={() => { setKeys((ks) => ks.filter((x) => x.id !== k.id)); toast(`${k.name} revoked`, { action: { label: "Undo", onClick: () => setKeys((ks) => [k, ...ks]) } }) }}>Revoke</Button>
              </li>
            ))}
            {keys.length === 0 && <li><span className="td-muted !text-[14px]">No keys. Agents can't reach your account.</span></li>}
          </ul>
        </Win>
      </section>

      <Dialog open={naming} onOpenChange={(o) => { if (!o) { setNaming(false); setSecret(null) } }}>
        <DialogContent className="sm:max-w-md">
          {secret ? (
            <div className="grid gap-4">
              <DialogHeader>
                <DialogTitle>Copy your key</DialogTitle>
                <DialogDescription>Give it to your agent. We will not show it again.</DialogDescription>
              </DialogHeader>
              <code className="ap-secret">{secret}</code>
              <DialogFooter>
                <Button className="bg-[#2f0ac2] text-white hover:bg-[#6244f2]" onClick={() => { navigator.clipboard?.writeText(secret).catch(() => {}); toast.success("Key copied"); setNaming(false); setSecret(null) }}>Copy and close</Button>
              </DialogFooter>
            </div>
          ) : (
            <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); create() }}>
              <DialogHeader>
                <DialogTitle>New API key</DialogTitle>
                <DialogDescription>Name it after the agent that will use it.</DialogDescription>
              </DialogHeader>
              <div className="grid gap-1.5">
                <Label htmlFor="ap-keyname">Name</Label>
                <Input id="ap-keyname" placeholder="Codex · finance laptop" value={keyName} onChange={(e) => setKeyName(e.target.value)} autoComplete="off" />
              </div>
              <DialogFooter>
                <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
                <Button type="submit" className="bg-[#2f0ac2] text-white hover:bg-[#6244f2]">Create key</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

// ponytail: example data. The real link carries a one-time code from POST /v1/whatsapp (#35);
// swap it in once the app has a session (#9). Until then the demo "connects" a few seconds after the click.
const DEMO_PHONE = "+358 40 123 4567"
const LINK = waLink("Hi Tendora, what's new?")

/** wa.me link as a pixel QR, for scanning a laptop screen with a phone. */
function QR({ text }: { text: string }) {
  const q = QRCode.create(text, { errorCorrectionLevel: "M" }).modules
  const cells = []
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.get(y, x)) cells.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />)
  return <svg role="img" aria-label="QR code: chat with your agent on WhatsApp" viewBox={`-2 -2 ${q.size + 4} ${q.size + 4}`} className="ap-qr" shapeRendering="crispEdges" fill="#000114">{cells}</svg>
}

function WhatsAppCard() {
  const [state, setState] = useState<"off" | "waiting" | "on">("off")
  const open = () => {
    if (state !== "off") return
    setState("waiting")
    setTimeout(() => { setState("on"); toast.success("WhatsApp connected. Your agent says hi.") }, 4000)
  }
  const title = <span className="inline-flex items-center gap-2"><WhatsAppLogo size={14} />whatsapp</span>

  if (state === "on") return (
    <Win title={title} status={`Connected · ${DEMO_PHONE}`} action={<button className="td-win-action" onClick={() => setState("off")}>Disconnect</button>}>
      <div className="grid gap-5">
        <div className="ap-chat is-wa" aria-label="Example conversation">
          <p className="is-them">New match: City of Chemnitz, AI inference service. Closes 18 Dec, fit 5 of 5, 4 of 7 requirements met. Prepare it?</p>
          <p className="is-me">Yes. What do you need from me?</p>
          <p className="is-them">A contact person for the buyer. I will order the trade register extract and fill the exclusion form.</p>
        </div>
        <a href={waLink()} target="_blank" rel="noreferrer" className="td-btn ap-wa-btn"><WhatsAppLogo size={18} color="currentColor" />Open chat in WhatsApp</a>
      </div>
    </Win>
  )

  return (
    <Win title={title}>
      <div className="ap-wa">
        <div className="grid gap-4 content-start">
          <div className="flex items-start gap-3">
            <WhatsAppLogo size={36} />
            <div>
              <b className="block text-[18px] font-medium leading-tight">Chat with your agent on WhatsApp</b>
              <p className="td-muted !text-[14px] mt-1">New tenders, questions and approvals in the chat you already use. Nothing to install.</p>
            </div>
          </div>
          <a href={LINK} target="_blank" rel="noreferrer" onClick={open} className="td-btn ap-wa-btn">
            {state === "waiting" ? <><Starburst />Waiting for your message…</> : <><WhatsAppLogo size={18} color="currentColor" />Open WhatsApp</>}
          </a>
          <p className="td-muted !text-[13px]">{state === "waiting" ? "Press send in WhatsApp. Your number links to your company." : "Opens a chat with your agent. Press send, and you're connected."}</p>
        </div>
        <figure className="ap-wa-qr">
          <QR text={LINK} />
          <figcaption>Or scan with your phone</figcaption>
        </figure>
      </div>
    </Win>
  )
}
