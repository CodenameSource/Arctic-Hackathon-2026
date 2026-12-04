// `node whatsapp/check.ts` — fails loudly if parsing, signing or formatting breaks.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";

// a stand-in API: every org has this phone linked
const api = createServer((_req, res) => res.end(JSON.stringify({ whatsapp: "4917612345678" }))).listen(0, "127.0.0.1");
await new Promise((r) => api.once("listening", r));
// a stand-in agent: streams two steps, then the reply (NDJSON), or plain JSON to a caller that doesn't ask for it
const agent = createServer(async (req, res) => {
  for await (const _ of req);
  if (!req.headers.accept?.includes("ndjson")) return void res.end(JSON.stringify({ reply: "plain" }));
  res.writeHead(200, { "content-type": "application/x-ndjson" });
  res.write('{"kind":"step","text":"Searching the web: cleaning Oslo"}\n{"kind":"text","text":"Hm"}\n');
  setTimeout(() => res.end('{"kind":"step","text":"Reading doffin.no"}\n{"reply":"Two new tenders."}\n'), 20);
}).listen(0, "127.0.0.1");
await new Promise((r) => agent.once("listening", r));
Object.assign(process.env, {
  TENDORA_API_URL: `http://127.0.0.1:${(api.address() as { port: number }).port}`, WHATSAPP_ACCESS_TOKEN: "",
  AGENT_URL: `http://127.0.0.1:${(agent.address() as { port: number }).port}/agent/chat`,
});
const { ask, decline, sendImage, textMessages, toWhatsApp, unreadMessages, validSignature } = await import("./server.ts");

const raw = Buffer.from('{"x":1}');
const sig = "sha256=" + createHmac("sha256", "s3cret").update(raw).digest("hex");
assert.equal(validSignature(raw, sig, "s3cret"), true);
assert.equal(validSignature(raw, sig, "other"), false);
assert.equal(validSignature(raw, undefined, "s3cret"), false);
assert.equal(validSignature(raw, "sha256=abc", "s3cret"), false);

const hook = { entry: [{ changes: [{ value: { messages: [
  { id: "wamid.1", from: "4917612345678", type: "text", text: { body: "Any new tenders?" } },
  { id: "wamid.2", from: "4917612345678", type: "image", image: {} },
  { id: "wamid.3", from: "4917612345678", type: "text", text: { body: "   " } },
], statuses: [{ id: "wamid.0", status: "read" }] } }] }] };
assert.deepEqual(textMessages(hook), [{ id: "wamid.1", from: "4917612345678", text: "Any new tenders?" }]);
assert.deepEqual(textMessages(null), []);
// what the agent can't read gets a fixed answer, once; a reaction gets none
const unread = { entry: [{ changes: [{ value: { messages: [...hook.entry[0].changes[0].value.messages,
  { id: "wamid.4", from: "4917612345678", type: "audio", audio: {} },
  { id: "wamid.5", from: "4917612345678", type: "reaction", reaction: { emoji: "👍" } },
] } }] }] };
assert.deepEqual(unreadMessages(unread), [{ id: "wamid.2", from: "4917612345678" }, { id: "wamid.4", from: "4917612345678" }]);
assert.deepEqual(unreadMessages(null), []);
const sent: string[] = [], log = console.log;
console.log = (...a: unknown[]) => void sent.push(a.join(" "));
await decline({ id: "wamid.2", from: "4917612345678" });
await decline({ id: "wamid.2", from: "4917612345678" });
console.log = log;
assert.equal(sent.filter((s) => s.includes("Profile page")).length, 1, "one answer per message, even when Meta redelivers it");
const tapped = { entry: [{ changes: [{ value: { messages: [{ id: "wamid.4", from: "1", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "yes", title: "Yes" } } }] } }] }] };
assert.deepEqual(textMessages(tapped), [{ id: "wamid.4", from: "1", text: "Yes" }], "a tapped button reads as its title");

// the agent's steps stream in while it works, then the reply
const steps: string[] = [];
assert.equal(await ask("11111111-2222-3333-4444-555555555555", { id: "w", from: "1", text: "news?" }, (s) => steps.push(s)), "Two new tenders.");
assert.deepEqual(steps, ["Searching the web: cleaning Oslo", "Reading doffin.no"]);
agent.close();

assert.deepEqual(toWhatsApp("## Matches\n- **Oslo** [TED](https://ted.europa.eu/x)"), ["*Matches*\n• *Oslo* TED: https://ted.europa.eu/x"]);
const long = toWhatsApp(("line\n").repeat(2000), 4000);
assert.ok(long.length === 3 && long.every((p) => p.length <= 4000));
// visuals: only real PNGs for a real org; then upload + image message (logged, no token)
const org = "11111111-2222-3333-4444-555555555555";
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100)]);
assert.equal((await sendImage("nope", png))[0], 400);
assert.equal((await sendImage(org, Buffer.from("not a png at all")))[0], 400);
assert.equal((await sendImage(org, png, "x".repeat(1025)))[0], 400);
assert.deepEqual(await sendImage(org, png, "Your pipeline"), [200, "sent"]);
api.close();
console.log("whatsapp check ok");
