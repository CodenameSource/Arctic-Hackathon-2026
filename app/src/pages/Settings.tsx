import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Px, Sq, Win } from "../ds"

type Key = { id: string; name: string; created: string; used: string }

export default function Settings() {
  const [phone, setPhone] = useState("")
  const [connected, setConnected] = useState(false)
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
        <Win title="plan" status="Payments by CREEM, merchant of record. Cancel any time.">
          <div className="flex items-baseline justify-between gap-4">
            <div><b className="text-[21px] font-normal tracking-[-0.015em]">Tendora</b><p className="td-muted !text-[14px]">All markets, unlimited tenders, WhatsApp alerts</p></div>
            <span className="text-[28px] tracking-[-0.02em]">€100<small className="td-muted !text-[13px]"> / month</small></span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-2 text-[13px]"><Sq color="#ff9f0a" />Trial · 12 days left</span>
            <Button className="td-btn is-primary" onClick={() => toast("Opens CREEM checkout (#10)")}>Subscribe</Button>
          </div>
        </Win>

        <Win title="whatsapp" status={connected ? `Connected · ${phone}` : "Chat with your agent from your phone"}>
          {connected ? (
            <div className="ap-chat" aria-label="Example conversation">
              <p className="is-them">New match: City of Chemnitz, AI inference service. Closes 18 Dec, fit 5 of 5, 4 of 7 requirements met. Prepare it?</p>
              <p className="is-me">Yes. What do you need from me?</p>
              <p className="is-them">A contact person for the buyer. I will order the trade register extract and fill the exclusion form.</p>
            </div>
          ) : (
            <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (phone.trim().length > 6) { setConnected(true); toast.success("WhatsApp connected. Say hi to your agent.") } }}>
              <div className="grid gap-2">
                <Label htmlFor="ap-phone" className="td-field-label">Phone number</Label>
                <Input id="ap-phone" type="tel" placeholder="+358 40 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} className="td-input" />
              </div>
              <Button type="submit" className="td-btn is-outline">Connect WhatsApp</Button>
            </form>
          )}
        </Win>

        <Win title="api-keys" className="ap-span-2" action={<button className="td-win-action" onClick={() => setNaming(true)}>New key</button>}
          status="Agents use these to set up and update your profile. A key is shown once.">
          <ul className="ap-list">
            {keys.map((k) => (
              <li key={k.id}>
                <span className="inline-flex items-center gap-3"><Px icon="key" size={20} /><span><b>{k.name}</b><small>Created {k.created} · used {k.used}</small></span></span>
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
