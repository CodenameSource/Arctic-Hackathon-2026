// WhatsApp ⇄ org agent bridge. Zero dependencies: `node whatsapp/server.ts` (Node ≥ 23.6).
// Meta Cloud API webhook in, agent reply out. Ported from Neuland's server/whatsapp.ts, minus its multi-tenant hardening.
import { createServer } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";

const env = process.env;
const PORT = Number(env.PORT ?? 8787);
const VERSION = env.WHATSAPP_API_VERSION ?? "v23.0";
const PHONE_ID = env.WHATSAPP_PHONE_NUMBER_ID ?? "";
const TOKEN = env.WHATSAPP_ACCESS_TOKEN ?? ""; // empty → sends are logged, not sent (local testing)
const AGENT_URL = env.AGENT_URL ?? ""; // empty → echo until the agent API (#8) exists
// Which org a phone belongs to: the Crispy Tenders API (POST /internal/whatsapp), where phones are linked with a one-time code.
const API_URL = env.TENDORA_API_URL ?? "";
// Without the API: a fixed list, sender phone (digits, no +) → org id, e.g. "4917612345678:<org uuid>".
const ORGS = new Map((env.WHATSAPP_ORGS ?? "").split(",").filter(Boolean).map((p) => p.split(":") as [string, string]));
const NOT_LINKED = "This number isn't linked to a company yet. In Crispy Tenders, open Settings → WhatsApp, or ask your agent for a WhatsApp link.";

type Resolved = { org: string; name?: string; linked?: boolean } | { reply: string };

/** The sender's org, or what to answer instead (not linked, expired link). */
async function resolve(msg: Inbound): Promise<Resolved> {
  if (!API_URL) {
    const org = ORGS.get(msg.from);
    return org ? { org } : { reply: NOT_LINKED };
  }
  const res = await fetch(`${API_URL}/internal/whatsapp`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.INTERNAL_API_KEY ?? ""}` },
    body: JSON.stringify({ phone: msg.from, text: msg.text }),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.ok) return res.json();
  if (res.status === 404) return { reply: NOT_LINKED };
  if (res.status === 402) return { reply: (await res.json()).error?.message ?? "Subscribe in Crispy Tenders to keep chatting." };
  if (res.status === 400) return { reply: `${(await res.json()).error?.message ?? "That didn't work."} Create a new link in Crispy Tenders Settings.` };
  throw new Error(`api ${res.status}`);
}

export type Inbound = { id: string; from: string; text: string };

export function validSignature(raw: Buffer, header: string | undefined, secret: string): boolean {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const given = Buffer.from(header.slice(7), "hex");
  const expected = createHmac("sha256", secret).update(raw).digest();
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function textMessages(body: any): Inbound[] {
  const out: Inbound[] = [];
  for (const entry of body?.entry ?? [])
    for (const change of entry?.changes ?? [])
      for (const m of change?.value?.messages ?? [])
        if (m?.type === "text" && m.id && m.from && m.text?.body?.trim()) out.push({ id: m.id, from: m.from, text: m.text.body });
  return out;
}

/** Agent Markdown → WhatsApp markup, split into bubbles under WhatsApp's 4096-char limit. */
export function toWhatsApp(markdown: string, max = 4000): string[] {
  let text = markdown
    .replace(/\[([^\]]+)]\(([^)]+)\)/g, "$1: $2")
    .replace(/^#{1,6}\s+(.+)$/gm, "*$1*")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/~~(.+?)~~/g, "~$1~")
    .replace(/^(\s*)[-*+]\s+/gm, "$1• ")
    .trim();
  const parts: string[] = [];
  while (text.length > max) {
    const cut = text.lastIndexOf("\n", max) > max / 2 ? text.lastIndexOf("\n", max) : max;
    parts.push(text.slice(0, cut).trim());
    text = text.slice(cut).trim();
  }
  return text ? [...parts, text] : parts;
}

async function graph(body: object): Promise<void> {
  if (!TOKEN) return console.log("[send, no token]", JSON.stringify(body));
  const res = await fetch(`https://graph.facebook.com/${VERSION}/${PHONE_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) console.error("meta", res.status, await res.text());
}

async function ask(org: string, msg: Inbound): Promise<string> {
  if (!AGENT_URL) return `(echo, agent not connected) ${org}: ${msg.text}`;
  // Contract for #8: POST { org, session, text } → { reply }. session = sender phone, so each person keeps a thread.
  const res = await fetch(AGENT_URL, {
    method: "POST",
    headers: { "content-type": "application/json", ...(env.AGENT_API_KEY ? { authorization: `Bearer ${env.AGENT_API_KEY}` } : {}) },
    body: JSON.stringify({ org, session: msg.from, text: msg.text }),
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (!res.ok) throw new Error(`agent ${res.status}`);
  return (await res.json()).reply ?? "";
}

const seen = new Set<string>(); // Meta redelivers; ponytail: in-memory, lost on restart

async function handle(msg: Inbound): Promise<void> {
  if (seen.has(msg.id)) return;
  seen.add(msg.id);
  if (seen.size > 5000) seen.delete(seen.values().next().value!);
  const to = msg.from;
  await graph({ status: "read", message_id: msg.id, typing_indicator: { type: "text" } }).catch(() => {});
  let reply: string;
  try {
    const who = await resolve(msg);
    if ("reply" in who) console.log("not linked or bad link", to); // phone shown so an operator can add it to WHATSAPP_ORGS
    reply = "reply" in who ? who.reply
      : who.linked ? `WhatsApp is connected to ${who.name}. Ask me anything about your tenders.`
      : await ask(who.org, msg);
  } catch (e) { console.error(e); reply = "Sorry, the agent didn't answer. Try again in a minute."; }
  for (const body of toWhatsApp(reply || "Done.")) await graph({ to, type: "text", text: { body, preview_url: false } });
}

if (import.meta.main) {
  for (const k of ["WHATSAPP_VERIFY_TOKEN", "WHATSAPP_APP_SECRET"]) if (!env[k]) throw new Error(`${k} is required`);
  createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/health") return void res.end("ok");
    if (url.pathname !== "/webhooks/whatsapp") return void res.writeHead(404).end();
    if (req.method === "GET") {
      const ok = url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === env.WHATSAPP_VERIFY_TOKEN;
      return void res.writeHead(ok ? 200 : 403).end(ok ? url.searchParams.get("hub.challenge") ?? "" : "");
    }
    if (req.method !== "POST") return void res.writeHead(405).end();
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks);
    if (!validSignature(raw, req.headers["x-hub-signature-256"] as string, env.WHATSAPP_APP_SECRET!)) return void res.writeHead(401).end();
    res.writeHead(200).end(); // ack fast; Meta retries slow webhooks
    let body: unknown;
    try { body = JSON.parse(raw.toString("utf8")); } catch { return; }
    for (const msg of textMessages(body)) handle(msg).catch(console.error);
  }).listen(PORT, () => console.log(`whatsapp bridge on :${PORT}/webhooks/whatsapp, agent: ${AGENT_URL || "echo"}`));
}
