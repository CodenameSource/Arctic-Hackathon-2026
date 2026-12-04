// WhatsApp ⇄ org agent bridge. Zero dependencies: `node whatsapp/server.ts` (Node ≥ 23.6).
// Meta Cloud API webhook in, agent reply out. Ported from Neuland's server/whatsapp.ts, minus its multi-tenant hardening.
import { createServer } from "node:http";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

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
const NOT_TEXT = "I can only read text here, so I didn't get that. To change your company picture, upload it on the Profile page in Crispy Tenders, or send me a link to the image.";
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

const messages = (body: any): any[] =>
  (body?.entry ?? []).flatMap((e: any) => (e?.changes ?? []).flatMap((c: any) => c?.value?.messages ?? [])).filter((m: any) => m?.id && m.from);

/** What the user wrote: a text, or the title of a button they tapped. */
export function textMessages(body: any): Inbound[] {
  const out: Inbound[] = [];
  for (const m of messages(body)) {
    const text = m.type === "text" ? m.text?.body
      : m.type === "interactive" ? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title
      : m.type === "button" ? m.button?.text : undefined;
    if (typeof text === "string" && text.trim()) out.push({ id: m.id, from: m.from, text });
  }
  return out;
}

// The agent reads text only. Without an answer, a photo, voice note or file would look ignored; a reaction needs none.
const UNREAD = new Set(["image", "sticker", "document", "audio", "video", "location", "contacts"]);
export function unreadMessages(body: any): Omit<Inbound, "text">[] {
  const out: Omit<Inbound, "text">[] = [];
  for (const entry of body?.entry ?? [])
    for (const change of entry?.changes ?? [])
      for (const m of change?.value?.messages ?? [])
        if (UNREAD.has(m?.type) && m.id && m.from) out.push({ id: m.id, from: m.from });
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

/** Meta's error code on failure (131047: the user hasn't written in 24 h), undefined when sent. */
async function graph(body: object): Promise<number | undefined> {
  if (!TOKEN) return void console.log("[send, no token]", JSON.stringify(body));
  const res = await fetch(`https://graph.facebook.com/${VERSION}/${PHONE_ID}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
    signal: AbortSignal.timeout(15_000),
  });
  if (res.ok) return;
  const text = await res.text();
  console.error("meta", res.status, text);
  try { return JSON.parse(text).error?.code ?? res.status; } catch { return res.status; }
}

// ── outbound: the org agent tells its user something (POST /send, INTERNAL_API_KEY) ──
const SENDS_PER_HOUR = Number(env.WHATSAPP_SENDS_PER_HOUR ?? 5);
const sends = new Map<string, number[]>(); // ponytail: in memory, per process

/** The org's linked phone, or the error to answer. */
async function phoneOf(org: string): Promise<string | [number, string]> {
  const res = await fetch(`${API_URL}/v1/onboarding`, {
    headers: { authorization: `Bearer ${env.INTERNAL_API_KEY ?? ""}`, "x-org-id": org }, signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) return [502, `api ${res.status}`];
  return (await res.json()).whatsapp || [404, "this company has no WhatsApp linked; the user can link one in Settings"];
}

/** Uploads a PNG to Meta's media store: its id for an image message, or Meta's error code. */
async function upload(png: Buffer): Promise<{ id: string } | { error: number }> {
  if (!TOKEN) { console.log("[upload, no token]", png.length, "bytes"); return { id: "local" }; }
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "image/png");
  form.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "visual.png");
  const res = await fetch(`https://graph.facebook.com/${VERSION}/${PHONE_ID}/media`, {
    method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: form, signal: AbortSignal.timeout(30_000),
  });
  const out = await res.json().catch(() => ({}));
  if (res.ok && out.id) return { id: out.id };
  console.error("meta media", res.status, JSON.stringify(out));
  return { error: out.error?.code ?? res.status };
}

// ── visuals: a PNG the org agent drew (POST /send-image, INTERNAL_API_KEY). In a chat too, so its own budget. ──
const IMAGES_PER_HOUR = Number(env.WHATSAPP_IMAGES_PER_HOUR ?? 20);
const images = new Map<string, number[]>();

export async function sendImage(org: string, png: Buffer, caption = ""): Promise<[number, string]> {
  // PNG signature, and Meta's 5 MB limit for images
  if (!/^[0-9a-f-]{36}$/.test(org) || png.length < 8 || png.readUInt32BE(0) !== 0x89504e47 || png.length > 5_000_000 || caption.length > 1024)
    return [400, "org (uuid) and png (base64 PNG up to 5 MB) required; caption up to 1024 characters"];
  const now = Date.now(), recent = (images.get(org) ?? []).filter((t) => t > now - 3600_000);
  if (recent.length >= IMAGES_PER_HOUR) return [429, `at most ${IMAGES_PER_HOUR} pictures per hour`];
  const to = await phoneOf(org);
  if (typeof to !== "string") return to;
  const media = await upload(png);
  if ("error" in media) return [502, `WhatsApp refused the upload (${media.error})`];
  const err = await graph({ to, type: "image", image: { id: media.id, ...(caption ? { caption } : {}) } });
  if (err === 131047) return [409, "the user hasn't written on WhatsApp in the last 24 hours, so WhatsApp only allows approved templates; not sent"];
  if (err !== undefined) return [502, `WhatsApp refused it (${err})`];
  images.set(org, [...recent, now]);
  return [200, "sent"];
}

export async function notify(org: string, text: string): Promise<[number, string]> {
  if (!/^[0-9a-f-]{36}$/.test(org) || !text.trim() || text.length > 3000) return [400, "org (uuid) and text (up to 3000 characters) required"];
  const now = Date.now(), recent = (sends.get(org) ?? []).filter((t) => t > now - 3600_000);
  if (recent.length >= SENDS_PER_HOUR) return [429, `at most ${SENDS_PER_HOUR} messages per hour; put the rest in one message later`];
  const to = await phoneOf(org);
  if (typeof to !== "string") return to;
  for (const body of toWhatsApp(text)) {
    const err = await graph({ to, type: "text", text: { body, preview_url: false } });
    if (err === 131047) return [409, "the user hasn't written on WhatsApp in the last 24 hours, so WhatsApp only allows approved templates; not sent"];
    if (err !== undefined) return [502, `WhatsApp refused it (${err})`];
  }
  sends.set(org, [...recent, now]);
  return [200, "sent"];
}

const sameSecret = (a: string, b: string) => !!b && createHash("sha256").update(a).digest().equals(createHash("sha256").update(b).digest());

/**
 * The agent's reply. Contract for #8: POST { org, session, text } → { reply }; session = sender phone, so each person
 * keeps a thread. We ask for NDJSON: one line per step the agent takes ({kind: "step", text}), `onStep` gets each, then
 * {reply} or {error}. An agent that answers plain JSON works too.
 */
export async function ask(org: string, msg: Inbound, onStep: (step: string) => void = () => {}): Promise<string> {
  if (!AGENT_URL) return `(echo, agent not connected) ${org}: ${msg.text}`;
  const res = await fetch(AGENT_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/x-ndjson", ...(env.AGENT_API_KEY ? { authorization: `Bearer ${env.AGENT_API_KEY}` } : {}) },
    body: JSON.stringify({ org, session: msg.from, text: msg.text }),
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (!res.ok) throw new Error(`agent ${res.status}`);
  if (!res.headers.get("content-type")?.includes("ndjson") || !res.body) return (await res.json()).reply ?? "";
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let o: { kind?: string; text?: string; reply?: string; error?: string };
      try { o = JSON.parse(line); } catch { continue; }
      if (typeof o.reply === "string") return o.reply;
      if (o.error) throw new Error(`agent: ${o.error}`);
      if (o.kind === "step" && o.text) onStep(o.text);
    }
  }
  throw new Error("agent: no reply");
}

// A long turn (a web search, a draft) takes minutes. WhatsApp's typing dots last ~25 s, so we renew them; and once, after
// PROGRESS_SECONDS, a short note of what the agent is doing, so the user knows it is working and on what.
const TYPING_MS = 20_000;
const PROGRESS_MS = Number(env.WHATSAPP_PROGRESS_SECONDS ?? 25) * 1000;

const seen = new Set<string>(); // Meta redelivers; ponytail: in-memory, lost on restart

/** False if this message id was handled already. */
function fresh(id: string): boolean {
  if (seen.has(id)) return false;
  seen.add(id);
  if (seen.size > 5000) seen.delete(seen.values().next().value!);
  return true;
}

/** Says the message can't be read. Fixed text: no agent turn, no free message used. */
export async function decline(msg: Omit<Inbound, "text">): Promise<void> {
  if (!fresh(msg.id)) return;
  await graph({ status: "read", message_id: msg.id }).catch(() => {});
  await graph({ to: msg.from, type: "text", text: { body: NOT_TEXT, preview_url: false } });
}

async function handle(msg: Inbound): Promise<void> {
  if (!fresh(msg.id)) return;
  const to = msg.from;
  const typing = () => graph({ status: "read", message_id: msg.id, typing_indicator: { type: "text" } }).catch(() => {});
  await typing();
  let reply: string, step = "";
  const renew = setInterval(typing, TYPING_MS);
  const note = PROGRESS_MS > 0 ? setTimeout(() => {
    if (step) void graph({ to, type: "text", text: { body: `_${step.length > 200 ? step.slice(0, 200) + "…" : step}…_`, preview_url: false } }).then(typing).catch(() => {});
  }, PROGRESS_MS) : undefined;
  try {
    const who = await resolve(msg);
    if ("reply" in who) console.log("not linked or bad link", to); // phone shown so an operator can add it to WHATSAPP_ORGS
    reply = "reply" in who ? who.reply
      : who.linked ? `WhatsApp is connected to ${who.name}. Ask me anything about your tenders.`
      : await ask(who.org, msg, (s) => { step = s; });
  } catch (e) { console.error(e); reply = "Sorry, the agent didn't answer. Try again in a minute."; }
  finally { clearInterval(renew); clearTimeout(note); }
  for (const body of toWhatsApp(reply || "Done.")) await graph({ to, type: "text", text: { body, preview_url: false } });
}

if (import.meta.main) {
  for (const k of ["WHATSAPP_VERIFY_TOKEN", "WHATSAPP_APP_SECRET"]) if (!env[k]) throw new Error(`${k} is required`);
  createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/health") return void res.end("ok");
    if (url.pathname === "/send-image" && req.method === "POST") {
      if (!sameSecret(req.headers.authorization ?? "", `Bearer ${env.INTERNAL_API_KEY ?? ""}`) || !env.INTERNAL_API_KEY) return void res.writeHead(401).end();
      let b: { org?: string; png?: string; caption?: string } = {};
      try {
        const chunks: Buffer[] = []; let size = 0;
        for await (const c of req) { size += (c as Buffer).length; if (size > 7_000_000) throw new Error("too large"); chunks.push(c as Buffer); }
        b = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {}
      const [status, message] = await sendImage(String(b.org ?? ""), Buffer.from(String(b.png ?? ""), "base64"), String(b.caption ?? ""))
        .catch((e) => [500, String(e)] as [number, string]);
      console.log(JSON.stringify({ sendImage: b.org, status }));
      return void res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ status, message }));
    }
    if (url.pathname === "/send" && req.method === "POST") {
      if (!sameSecret(req.headers.authorization ?? "", `Bearer ${env.INTERNAL_API_KEY ?? ""}`) || !env.INTERNAL_API_KEY) return void res.writeHead(401).end();
      let b: { org?: string; text?: string } = {};
      try { const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer); b = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {}
      const [status, message] = await notify(String(b.org ?? ""), String(b.text ?? "")).catch((e) => [500, String(e)] as [number, string]);
      console.log(JSON.stringify({ send: b.org, status }));
      return void res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ status, message }));
    }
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
    for (const msg of unreadMessages(body)) decline(msg).catch(console.error);
  }).listen(PORT, () => console.log(`whatsapp bridge on :${PORT}/webhooks/whatsapp, agent: ${AGENT_URL || "echo"}`));
}
