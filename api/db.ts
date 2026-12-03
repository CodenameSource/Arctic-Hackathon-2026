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
/** Rows the filter matched after the update; empty if none did. */
export const update = async (table: string, query: string, patch: Row): Promise<Row[]> =>
  (await sb(`/rest/v1/${table}?${query}`, { method: "PATCH", headers: JSON_, body: JSON.stringify(patch) }))!.json();
export { q };

const objectPath = (org: string, path: string) => `${org}/${path}`.split("/").map(q).join("/");

export async function readFile(org: string, path: string): Promise<string | undefined> {
  return (await sb(`/storage/v1/object/authenticated/${BUCKET}/${objectPath(org, path)}`))?.text();
}

export async function writeFile(org: string, path: string, data: Blob | string, type = "text/markdown; charset=utf-8") {
  await sb(`/storage/v1/object/${BUCKET}/${objectPath(org, path)}`, { method: "POST", headers: { "content-type": type, "x-upsert": "true" }, body: data });
}

/** Supabase Auth magic link to `email`; creates the login user on first use. */
export async function sendMagicLink(email: string, redirect?: string) {
  await sb(`/auth/v1/otp${redirect ? `?redirect_to=${q(redirect)}` : ""}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, create_user: true }),
  });
}
