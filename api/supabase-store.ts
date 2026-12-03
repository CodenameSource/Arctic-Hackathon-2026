// Org storage on Supabase: rows in Postgres, files in the private org-files bucket under <slug>/.
// Same exports as the local-folder store, but every call is async.
// Paths are relative to the org folder and must be checked by the caller.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set");

const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const bucket = db.storage.from("org-files");

export const ORGS_DIR = `${url} · org-files`;

export type Org = { slug: string; name: string; email: string; searchStarted?: string };
export type Doc = { id: string; org: string; kind: string; path: string; size: number };
export type FileInfo = { path: string; size: number; updated: string };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UNIQUE_VIOLATION = "23505";

function fail(what: string, error: { message: string } | null): never {
  throw new Error(`${what}: ${error?.message ?? "unknown error"}`);
}

function slugBase(company: string): string {
  return company.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36) || "org";
}

async function orgId(slug: string): Promise<string | undefined> {
  const { data, error } = await db.from("orgs").select("id").eq("slug", slug).maybeSingle();
  if (error) fail("find org", error);
  return data?.id;
}

/** New user, org and API key. The key is returned once and stored only as its sha256. Undefined if the email is taken. */
export async function createOrg(email: string, company: string, website: string, profile: string): Promise<{ org: string; key: string } | undefined> {
  void website; // lives in profile.md
  const user = await db.auth.admin.createUser({ email: email.trim().toLowerCase() });
  if (user.error) {
    if (user.error.code === "email_exists") return;
    fail("create user", user.error);
  }
  const userId = user.data.user.id;

  try {
    const base = slugBase(company);
    let org: { id: string; slug: string } | undefined;
    for (let i = 1; !org; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      const { data, error } = await db.from("orgs").insert({ name: company, slug }).select("id, slug").single();
      if (error?.code === UNIQUE_VIOLATION && i < 100) continue;
      if (error) fail("create org", error);
      org = data;
    }

    const key = `tnd_${randomBytes(32).toString("base64url")}`;
    const member = await db.from("members").insert({ org_id: org.id, user_id: userId });
    if (member.error) fail("add member", member.error);
    const apiKey = await db.from("api_keys").insert({ org_id: org.id, key_hash: sha256(key) });
    if (apiKey.error) fail("store key", apiKey.error);
    await writeFile(org.slug, "profile.md", Buffer.from(profile));
    return { org: org.slug, key };
  } catch (e) {
    // Undo the signup so the email can be used again; deleting the user cascades to its membership.
    await db.auth.admin.deleteUser(userId);
    throw e;
  }
}

export async function orgForKey(key: string): Promise<string | undefined> {
  const { data, error } = await db.from("api_keys").select("orgs(slug)").eq("key_hash", sha256(key)).maybeSingle();
  if (error) fail("check key", error);
  return (data?.orgs as { slug: string } | null)?.slug;
}

export async function getOrg(slug: string): Promise<Org | undefined> {
  const { data, error } = await db.from("orgs")
    .select("name, slug, search_started_at, members(user_id)").eq("slug", slug).maybeSingle();
  if (error) fail("get org", error);
  if (!data) return;
  const userId = (data.members as { user_id: string }[])[0]?.user_id;
  const email = userId ? (await db.auth.admin.getUserById(userId)).data.user?.email ?? "" : "";
  return { slug: data.slug, name: data.name, email, searchStarted: data.search_started_at ?? undefined };
}

/** Marks the first search as started; true only the first time, even with concurrent callers. */
export async function markSearchStarted(slug: string): Promise<boolean> {
  const { data, error } = await db.from("orgs").update({ search_started_at: new Date().toISOString() })
    .eq("slug", slug).is("search_started_at", null).select("id");
  if (error) fail("mark search", error);
  return data.length === 1;
}

// ── files ──
const objectPath = (slug: string, path: string) => `${slug}/${path}`;

const TYPES: Record<string, string> = {
  md: "text/markdown", txt: "text/plain", json: "application/json", pdf: "application/pdf",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg",
};
const contentType = (path: string) => TYPES[path.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";

export async function readFile(slug: string, path: string): Promise<Buffer | undefined> {
  const { data, error } = await bucket.download(objectPath(slug, path));
  if (error) return undefined;
  return Buffer.from(await data.arrayBuffer());
}

export async function writeFile(slug: string, path: string, data: Buffer): Promise<void> {
  const { error } = await bucket.upload(objectPath(slug, path), data, { upsert: true, contentType: contentType(path) });
  if (error) fail(`write ${path}`, error);
}

/** Deletes a file, or every file under a folder. False if nothing was there. */
export async function deleteFile(slug: string, path: string): Promise<boolean> {
  const folder = path.replace(/\/+$/, "");
  const paths = [folder, ...(await listFiles(slug, `${folder}/`)).map((f) => f.path)];
  const { data, error } = await bucket.remove(paths.map((p) => objectPath(slug, p)));
  if (error) fail(`delete ${path}`, error);
  return data.length > 0;
}

/** Every file under the prefix, recursively, sorted by path. */
export async function listFiles(slug: string, prefix = ""): Promise<FileInfo[]> {
  const start = prefix.includes("/") ? prefix.slice(0, prefix.lastIndexOf("/")) : "";
  const files: FileInfo[] = [];
  const walk = async (folder: string) => {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await bucket.list(objectPath(slug, folder), { limit: 1000, offset });
      if (error) fail(`list ${folder}`, error);
      for (const entry of data) {
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.id === null) await walk(path); // folders have no id
        else files.push({ path, size: entry.metadata?.size ?? 0, updated: entry.updated_at ?? entry.created_at ?? "" });
      }
      if (data.length < 1000) break;
    }
  };
  await walk(start);
  return files.filter((f) => f.path.startsWith(prefix)).sort((a, b) => a.path.localeCompare(b.path));
}

// ── documents: a row (id, kind) plus the file at documents/<id>/<filename> ──
export async function addDocument(slug: string, kind: string, filename: string, data: Buffer): Promise<Doc> {
  const org = await orgId(slug);
  if (!org) throw new Error(`no org ${slug}`);
  const id = randomUUID();
  const path = `documents/${id}/${filename}`;
  await writeFile(slug, path, data);
  const { error } = await db.from("documents").insert({ id, org_id: org, kind, path });
  if (error) {
    await bucket.remove([objectPath(slug, path)]);
    fail("add document", error);
  }
  return { id, org: slug, kind, path, size: data.length };
}

/** Documents whose file still exists (the file API can delete them). */
export async function listDocuments(slug: string): Promise<Doc[]> {
  const org = await orgId(slug);
  if (!org) return [];
  const { data, error } = await db.from("documents").select("id, kind, path").eq("org_id", org);
  if (error) fail("list documents", error);
  const sizes = new Map((await listFiles(slug, "documents/")).map((f) => [f.path, f.size]));
  return data.filter((d) => sizes.has(d.path)).map((d) => ({ id: d.id, org: slug, kind: d.kind, path: d.path, size: sizes.get(d.path)! }));
}
