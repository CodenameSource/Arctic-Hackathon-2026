// Supabase over REST with the secret key (server only): Postgres via PostgREST, files in the private `org-files` bucket
// under `<org id>/` (docs/storage.md). No client library: a few fetch calls.
const env = process.env;
const URL_ = env.SUPABASE_URL ?? "";
const KEY = env.SUPABASE_SECRET_KEY ?? "";
if (!URL_ || !KEY) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set (local stack: `supabase start`, then `supabase status`)");
const BUCKET = "org-files";

/** Throws on any error except a missing object, which comes back as `undefined`. */
async function sb(path: string, init: RequestInit = {}): Promise<Response | undefined> {
  const res = await fetch(URL_ + path, { ...init, headers: { apikey: KEY, authorization: `Bearer ${KEY}`, ...init.headers } });
  if (res.ok) return res;
  const text = await res.text();
  if (res.status === 404 || text.includes('"NoSuchKey"')) return undefined; // Storage answers a missing object with 400 + NoSuchKey
  throw new Error(`supabase ${init.method ?? "GET"} ${path.split("?")[0]}: ${res.status} ${text}`);
}

const JSON_ = { "content-type": "application/json", prefer: "return=representation" };
const q = encodeURIComponent;

export type Row = Record<string, any>;
export const select = async (table: string, query: string): Promise<Row[]> => (await sb(`/rest/v1/${table}?${query}`))!.json();
export const insert = async (table: string, row: Row): Promise<Row> =>
  (await (await sb(`/rest/v1/${table}`, { method: "POST", headers: JSON_, body: JSON.stringify(row) }))!.json())[0];
/** Inserts the rows, skipping any that clash on `onConflict` (columns of a unique key). Returns the rows inserted. */
export const insertNew = async (table: string, rows: Row[], onConflict: string): Promise<Row[]> =>
  (await (await sb(`/rest/v1/${table}?on_conflict=${onConflict}`, {
    method: "POST", headers: { ...JSON_, prefer: "return=representation,resolution=ignore-duplicates" }, body: JSON.stringify(rows),
  }))!.json());
/** Rows the filter matched after the update; empty if none did. */
export const update = async (table: string, query: string, patch: Row): Promise<Row[]> =>
  (await sb(`/rest/v1/${table}?${query}`, { method: "PATCH", headers: JSON_, body: JSON.stringify(patch) }))!.json();
export const remove = async (table: string, query: string): Promise<void> => void await sb(`/rest/v1/${table}?${query}`, { method: "DELETE" });
export { q };

const objectPath = (org: string, path: string) => `${org}/${path}`.split("/").map(q).join("/");

export async function readFile(org: string, path: string): Promise<string | undefined> {
  return (await sb(`/storage/v1/object/authenticated/${BUCKET}/${objectPath(org, path)}`))?.text();
}

/** No signed URL or unbounded buffering for private evidence. */
export async function readBoundedFile(org:string,path:string,max:number):Promise<Buffer|undefined> {
  const response = await sb(`/storage/v1/object/authenticated/${BUCKET}/${objectPath(org,path)}`, {signal:AbortSignal.timeout(3500)})
  if (!response?.body) return
  const reader = response.body.getReader(), chunks:Uint8Array[] = []
  let length=0
  try {
    while (true) {
      const {done,value} = await reader.read()
      if (done) return Buffer.concat(chunks,length)
      length += value.byteLength
      if (length > max) return
      chunks.push(value)
    }
  } catch { /* Missing or unreadable input is not evidence. */ }
  finally { await reader.cancel().catch(()=>{}) }
}

export async function readBoundedText(org:string,path:string,max:number):Promise<string|undefined> {
  const bytes = await readBoundedFile(org,path,max)
  if (bytes) try {
    const text = new TextDecoder("utf-8",{fatal:true}).decode(bytes)
    if (!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return text
  } catch { /* Binary and invalid UTF-8 are not text evidence. */ }
}

export async function writeFile(org: string, path: string, data: Blob | string | Buffer, type = "text/markdown; charset=utf-8") {
  await sb(`/storage/v1/object/${BUCKET}/${objectPath(org, path)}`, { method: "POST", headers: { "content-type": type, "x-upsert": "true" }, body: data });
}

/** True if the file existed. */
export async function deleteFile(org: string, path: string): Promise<boolean> {
  const res = await sb(`/storage/v1/object/${BUCKET}`, {
    method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ prefixes: [`${org}/${path}`] }),
  });
  return ((await res?.json()) ?? []).length > 0;
}

/** Download link valid for `seconds`; undefined if the file doesn't exist. */
export async function signedUrl(org: string, path: string, seconds = 600): Promise<string | undefined> {
  const res = await sb(`/storage/v1/object/sign/${BUCKET}/${objectPath(org, path)}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expiresIn: seconds }),
  });
  return res && `${URL_}/storage/v1${(await res.json()).signedURL}`;
}

export type FileInfo = { path: string; size: number; updated: string };

/** Every file under `prefix` in the org's folder, recursively, sorted by path. */
export async function listFiles(org: string, prefix = ""): Promise<FileInfo[]> {
  const files: FileInfo[] = [];
  const walk = async (folder: string) => {
    for (let offset = 0; ; offset += 1000) {
      const res = await sb(`/storage/v1/object/list/${BUCKET}`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ prefix: folder ? `${org}/${folder}` : org, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
      });
      const items: Row[] = (await res?.json()) ?? [];
      for (const it of items) {
        const path = folder ? `${folder}/${it.name}` : it.name;
        if (it.id === null) await walk(path); // folders have no id
        else files.push({ path, size: it.metadata?.size ?? 0, updated: it.updated_at ?? it.created_at ?? "" });
      }
      if (items.length < 1000) break;
    }
  };
  await walk(prefix.includes("/") ? prefix.slice(0, prefix.lastIndexOf("/")) : "");
  return files.filter((f) => f.path.startsWith(prefix)).sort((a, b) => a.path.localeCompare(b.path));
}

/** The Supabase Auth user behind a browser access token; undefined if the token is invalid or expired. */
export async function getUser(token: string): Promise<Row | undefined> {
  const res = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, authorization: `Bearer ${token}` } });
  return res.ok ? res.json() : undefined;
}

/** A fresh browser session for a refresh token; undefined if it was used or revoked. */
export async function refreshSession(refresh_token: string): Promise<Row | undefined> {
  const res = await fetch(`${URL_}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST", headers: { apikey: KEY, "content-type": "application/json" }, body: JSON.stringify({ refresh_token }),
  });
  return res.ok ? res.json() : undefined;
}

/** True if `code` is the latest email code Supabase sent to `email` (it expires and is single use). */
export async function verifyCode(email: string, code: string): Promise<boolean> {
  const res = await fetch(`${URL_}/auth/v1/verify`, {
    method: "POST", headers: { apikey: KEY, "content-type": "application/json" }, body: JSON.stringify({ type: "email", email, token: code }),
  });
  if (res.status >= 500 || res.status === 429) throw new Error(`supabase verify: ${res.status} ${await res.text()}`);
  return res.ok;
}

/** A fresh email code without sending an email (the check; it replaces the emailed one). */
export async function emailCodeFor(email: string): Promise<string> {
  const res = await sb(`/auth/v1/admin/generate_link`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "magiclink", email }) });
  return (await res!.json()).email_otp;
}

/** A one-time login link without sending an email (seed and support). */
export async function loginLink(email: string, redirect?: string): Promise<string> {
  const res = await sb(`/auth/v1/admin/generate_link`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "magiclink", email, redirect_to: redirect }),
  });
  return (await res!.json()).action_link;
}

/** Supabase Auth magic link to `email`; creates the login user on first use. */
export async function sendMagicLink(email: string, redirect?: string) {
  await sb(`/auth/v1/otp${redirect ? `?redirect_to=${q(redirect)}` : ""}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, create_user: true }),
  });
}
