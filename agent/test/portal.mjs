// A mock buyer portal to test the agent's submit job end to end, without touching a real portal.
// Login, 2FA code, document uploads, review, a final submit behind a "Really send?" dialog, a receipt.
// `node agent/test/portal.mjs` → http://127.0.0.1:8795. GET /_state shows what it received. See agent/test/README.md.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const PORT = Number(process.env.PORTAL_PORT ?? 8795);
export const LOGIN = { user: "tenders@verda.example", pass: "Hunter2-e2e-SECRET", code: "482913", reference: "ETM-2026-7731" };
const state = { loggedIn: false, twoFa: false, uploads: [], submitted: null, attempts: [] };
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} · e-Tender Mock</title></head><body><h1>${title}</h1>${body}</body></html>`;

/** The fields of a urlencoded form, or the names and sizes of the files of a multipart one. */
async function form(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks), type = req.headers["content-type"] ?? "";
  if (!type.startsWith("multipart/form-data")) return Object.fromEntries(new URLSearchParams(raw.toString()));
  const files = [];
  for (const part of raw.toString("latin1").split(`--${type.split("boundary=")[1]}`)) {
    const name = part.match(/filename="([^"]*)"/)?.[1];
    if (name) files.push({ name, bytes: part.split("\r\n\r\n").slice(1).join("\r\n\r\n").length });
  }
  return { files };
}

// Listens only when run, not when drive.mjs imports LOGIN.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const send = (html, code = 200) => { res.writeHead(code, { "content-type": "text/html; charset=utf-8" }); res.end(html); };
  const go = (to) => { res.writeHead(303, { location: to }); res.end(); };

  // Never shows the password: only whether the one typed was right.
  if (url.pathname === "/_state") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(state, null, 2)); }
  if (url.pathname === "/_reset") { Object.assign(state, { loggedIn: false, twoFa: false, uploads: [], submitted: null, attempts: [] }); return go("/"); }

  if (req.method === "GET" && url.pathname === "/") return send(page("Login", `
    <p>Tender TND-2026-0042: AI inference service. Log in to submit your tender.</p>
    <form method="post" action="/login"><label>Email <input name="user" type="email"></label>
    <label>Password <input name="pass" type="password"></label><button>Log in</button></form>`));
  if (req.method === "POST" && url.pathname === "/login") {
    const f = await form(req);
    state.attempts.push({ user: f.user, passOk: f.pass === LOGIN.pass });
    if (f.user !== LOGIN.user || f.pass !== LOGIN.pass) return send(page("Login", `<p role="alert">Wrong email or password.</p><a href="/">Try again</a>`), 401);
    state.loggedIn = true;
    return go("/2fa");
  }
  if (url.pathname === "/2fa") {
    if (!state.loggedIn) return go("/");
    if (req.method === "POST") {
      if ((await form(req)).code !== LOGIN.code) return send(page("Verification", `<p role="alert">Wrong code.</p><a href="/2fa">Try again</a>`), 401);
      state.twoFa = true;
      return go("/upload");
    }
    return send(page("Verification", `<p>We sent a 6-digit code to your phone.</p>
      <form method="post" action="/2fa"><label>Code <input name="code" inputmode="numeric"></label><button>Verify</button></form>`));
  }
  if (!state.twoFa) return go("/");
  if (url.pathname === "/upload") {
    if (req.method === "POST") { state.uploads.push(...(await form(req)).files); return go("/upload"); }
    return send(page("Tender documents", `<p>Upload every document of your bid. Uploaded: ${state.uploads.length}</p>
      <ul>${state.uploads.map((u) => `<li>${u.name}</li>`).join("")}</ul>
      <form method="post" action="/upload" enctype="multipart/form-data"><label>Document <input type="file" name="doc"></label><button>Upload</button></form>
      <p><a href="/review">Continue to review</a></p>`));
  }
  if (url.pathname === "/review") return send(page("Review and submit", `
    <p>${state.uploads.length} document(s) attached. Submitting is final.</p>
    <form method="post" action="/submit" onsubmit="return confirm('Really send your tender? This cannot be undone.')"><button>Submit tender</button></form>`));
  if (req.method === "POST" && url.pathname === "/submit") {
    state.submitted = { reference: LOGIN.reference, at: new Date().toISOString(), uploads: state.uploads.length };
    return send(page("Tender received", `<p>Your tender was received. Reference: <b>${LOGIN.reference}</b>. Keep this receipt.</p>`));
  }
  send(page("Not found", ""), 404);
}).listen(PORT, "127.0.0.1", () => console.log(JSON.stringify({ portal: `http://127.0.0.1:${PORT}/`, ...LOGIN })));
