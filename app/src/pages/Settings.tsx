import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api } from "../api"
import { Px, Win } from "../ds"
import BillingSettings from "./BillingSettings"

type Key = { id: string; prefix: string; created_at: string }
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })

export default function Settings() {
  const [phone, setPhone] = useState("")
  const [connected, setConnected] = useState(false)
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
        <Win title="plan" status="Checkout by CREEM · Test mode">
          <div><b className="text-[21px] font-normal tracking-[-0.015em]">Tendora</b><p className="td-muted !text-[14px]">All markets, unlimited tenders, WhatsApp alerts</p></div>
          <BillingSettings />
        </Win>

        <Win title="whatsapp" status={connected ? `Connected · ${phone}` : undefined}>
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

        <Win title="api-keys" className="ap-span-2" action={<button className="td-win-action" onClick={() => setNaming(true)}>New key</button>}>
          <ul className="ap-list">
            {keys?.map((k) => (
              <li key={k.id}>
                <span className="inline-flex items-center gap-3"><Px icon="key" size={20} /><span><b className="font-mono !text-[14px]">{k.prefix}…</b><small>Created {day(k.created_at)}</small></span></span>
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
              <code className="ap-secret">{secret}</code>
              <DialogFooter>
                <Button className="bg-[#2f0ac2] text-white hover:bg-[#6244f2]" onClick={() => { navigator.clipboard?.writeText(secret).catch(() => {}); toast.success("Key copied"); setNaming(false); setSecret(null) }}>Copy and close</Button>
              </DialogFooter>
            </div>
          ) : (
            <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!creating) void create() }}>
              <DialogHeader>
                <DialogTitle>New API key</DialogTitle>
                <DialogDescription>A key gives an agent full access to your Tendora account. Revoke it here any time.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
                <Button type="submit" disabled={creating} className="bg-[#2f0ac2] text-white hover:bg-[#6244f2]">{creating ? "Creating…" : "Create key"}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
