import { useEffect, useState } from "react"
import { Copy } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import QRCode from "qrcode"
import { api, ApiError } from "../api"
import { Px, Starburst, TextLink, Win, WhatsAppLogo, waLink } from "../ds"
import { useStore } from "../store"
import { Plan } from "./Billing"
import { MonitorsCard } from "../components/Monitors"

type Key = { id: string; prefix: string; created_at: string }
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

export default function Settings() {
  const { me } = useStore()
  const [keys, setKeys] = useState<Key[] | null>(null)
  const [naming, setNaming] = useState(false)
  const [creating, setCreating] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)
  useEffect(() => { api<{ keys: Key[] }>("/v1/keys").then((r) => setKeys(r.keys), (e) => { setKeys([]); toast.error(e.message) }) }, [])

  const create = async () => {
    setCreating(true)
    try {
      const k = await api<Key & { key: string }>("/v1/keys", { method: "POST" })
      setKeys((ks) => [k, ...(ks ?? [])])
      setSecret(k.key)
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not create a key") }
    finally { setCreating(false) }
  }
  const revoke = async (k: Key) => {
    setKeys((ks) => ks?.filter((x) => x.id !== k.id) ?? null)
    try { await api(`/v1/keys/${k.id}`, { method: "DELETE" }); toast(`Key ${k.prefix}… revoked. Agents using it are locked out.`) }
    catch (e) { setKeys((ks) => [k, ...(ks ?? [])]); toast.error(e instanceof Error ? e.message : "Could not revoke") }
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
        <Win title="plan" status={me?.billing.mode === "test" ? "Billing by CREEM · Test mode" : me?.billing.mode === "live" ? "Billing by CREEM" : undefined}>
          <Plan />
        </Win>

        <WhatsAppCard />

        <MonitorsCard />

        <Win title="api-keys" className="ap-span-2" action={<button className="td-win-action" onClick={() => setNaming(true)}>New key</button>}>
          <ul className="ap-list">
            {keys?.map((k) => (
              <li key={k.id}>
                <span className="inline-flex items-center gap-3"><Px icon="key" size={20} /><span><span className="inline-flex items-center gap-1.5"><b className="font-mono !text-[14px]">{k.prefix}…</b><CopyButton text={k.prefix} label="Key prefix" /></span><small>Created {day(k.created_at)}</small></span></span>
                <Button className="td-btn is-small" onClick={() => void revoke(k)}>Revoke</Button>
              </li>
            ))}
            {keys === null && <li><span className="td-muted !text-[14px]">Loading…</span></li>}
            {keys?.length === 0 && <li><span className="td-muted !text-[14px]">No keys. Agents can't reach your account.</span></li>}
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
              <div className="flex items-center gap-2"><code className="ap-secret min-w-0 flex-1">{secret}</code><CopyButton text={secret} label="Key" /></div>
              <DialogFooter>
                <Button className="bg-[#f25410] text-white hover:bg-[#ff7a3d]" onClick={() => { navigator.clipboard?.writeText(secret).catch(() => {}); toast.success("Key copied"); setNaming(false); setSecret(null) }}>Copy and close</Button>
              </DialogFooter>
            </div>
          ) : (
            <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!creating) void create() }}>
              <DialogHeader>
                <DialogTitle>New API key</DialogTitle>
                <DialogDescription>A key gives an agent full access to your Crispy Tenders account. Revoke it here any time.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
                <Button type="submit" disabled={creating} className="bg-[#f25410] text-white hover:bg-[#ff7a3d]">{creating ? "Creating…" : "Create key"}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

/** wa.me link as a pixel QR, for scanning a laptop screen with a phone. */
function QR({ text }: { text: string }) {
  const q = QRCode.create(text, { errorCorrectionLevel: "M" }).modules
  const cells = []
  for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.get(y, x)) cells.push(<rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} />)
  return <svg role="img" aria-label="QR code: chat with your agent on WhatsApp" viewBox={`-2 -2 ${q.size + 4} ${q.size + 4}`} className="ap-qr" shapeRendering="crispEdges" fill="#000114">{cells}</svg>
}

/** POST /v1/whatsapp gives a wa.me link with a one-time "link <code>"; sending it links the phone (#35). We poll until it shows up. */
function WhatsAppCard() {
  const { me, reload, setPaywall } = useStore()
  const phone = me?.whatsapp, locked = !!me?.billing.paywall
  const [link, setLink] = useState<string | null>(null)
  const [offline, setOffline] = useState(false)
  const [waiting, setWaiting] = useState(false)

  useEffect(() => {
    if (phone || link || locked) return
    api<{ link: string }>("/v1/whatsapp", { method: "POST" }).then((r) => setLink(r.link), (e) => {
      if (e instanceof ApiError && e.code === "whatsapp_unavailable") setOffline(true)
      else toast.error(e.message)
    })
  }, [phone, link, locked])
  useEffect(() => {
    if (!waiting || phone) return
    const t = window.setInterval(() => void reload(), 3000)
    return () => window.clearInterval(t)
  }, [waiting, phone, reload])
  useEffect(() => { if (phone && waiting) { setWaiting(false); toast.success("WhatsApp connected. Say hi to your agent.") } }, [phone, waiting])

  const disconnect = async () => {
    try { await api("/v1/whatsapp", { method: "DELETE" }); setLink(null); await reload(); toast("WhatsApp disconnected") }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not disconnect") }
  }
  const title = <span className="inline-flex items-center gap-2"><WhatsAppLogo size={14} />whatsapp</span>

  if (phone) return (
    <Win title={title} status={`Connected · +${phone}`} action={<button className="td-win-action" onClick={() => void disconnect()}>Disconnect</button>}>
      <div className="grid gap-4">
        <p className="td-muted !text-[14px]">Ask about tenders, deadlines and requirements. Your agent answers from your files and the web.</p>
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
          {locked ? <TextLink onClick={() => setPaywall(true)}>Comes with the plan</TextLink> : offline ? <p className="td-muted !text-[13px]">WhatsApp isn't set up on this server yet (WHATSAPP_NUMBER).</p> : <>
            <a href={link ?? undefined} target="_blank" rel="noreferrer" onClick={() => setWaiting(true)} aria-disabled={!link} className="td-btn ap-wa-btn">
              {waiting ? <><Starburst />Waiting for your message…</> : <><WhatsAppLogo size={18} color="currentColor" />Open WhatsApp</>}
            </a>
            <p className="td-muted !text-[13px]">{waiting ? "Press send in WhatsApp. Your number links to your company." : "Opens a chat with your agent with a one-time code. Press send, and you're connected. The link is valid 15 minutes."}</p>
          </>}
        </div>
        {link && <figure className="ap-wa-qr"><QR text={link} /><figcaption>Or scan with your phone</figcaption></figure>}
      </div>
    </Win>
  )
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const copy = () => navigator.clipboard?.writeText(text).then(() => toast.success(`${label} copied`), () => toast.error("Clipboard unavailable"))
  return (
    <button type="button" onClick={() => void copy()} title={`Copy ${label.toLowerCase()}`} aria-label={`Copy ${label.toLowerCase()}`}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--g1)] hover:text-current">
      <Copy size={14} />
    </button>
  )
}
