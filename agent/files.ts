// Org files through our file API (docs/storage.md, api/). TENDORA_API_URL is its /v1 base. The org agent never touches Supabase or a disk folder:
// every call carries the internal key and X-Org-Id, and the API keeps paths inside that org's folder.

export type FileEntry = { path: string; size?: number; updated?: string };

export class FileApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Relative, no `..`, no backslashes or empty segments. The API checks too; this keeps junk off the wire. */
export function cleanPath(path: string): string {
  const p = path.trim().replace(/^\.\//, "");
  if (!p || p.startsWith("/") || p.includes("\\") || p.split("/").some((s) => s === ".." || s === "." || s === ""))
    throw new FileApiError(400, `bad path: ${path}`);
  return p;
}

export function fileApi(org: string, base = process.env.TENDORA_API_URL ?? "", key = process.env.INTERNAL_API_KEY ?? "") {
  if (!base) throw new Error("TENDORA_API_URL is not set");
  const headers = { authorization: `Bearer ${key}`, "x-org-id": org };
  const url = (p: string) => `${base.replace(/\/$/, "")}${p}`;
  const encode = (path: string) => cleanPath(path).split("/").map(encodeURIComponent).join("/");

  async function call(method: string, path: string, init: { body?: string | Uint8Array; type?: string } = {}): Promise<Response> {
    const res = await fetch(url(path), {
      method,
      headers: { ...headers, ...(init.type ? { "content-type": init.type } : {}) },
      body: init.body,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new FileApiError(res.status, `${method} ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res;
  }

  return {
    async list(prefix = ""): Promise<FileEntry[]> {
      // a folder prefix keeps its trailing slash ("tenders/")
      const q = prefix ? `?prefix=${encodeURIComponent(cleanPath(prefix.replace(/\/$/, "")) + (prefix.endsWith("/") ? "/" : ""))}` : "";
      const body = await (await call("GET", `/files${q}`)).json();
      return Array.isArray(body) ? body : body.files ?? [];
    },
    async read(path: string): Promise<string> {
      return (await call("GET", `/files/${encode(path)}`)).text();
    },
    /** Any file as bytes. Binary files come through the API's redirect to a signed URL (fetch drops the key on the way). */
    async download(path: string): Promise<Buffer> {
      return Buffer.from(await (await call("GET", `/files/${encode(path)}`)).arrayBuffer());
    },
    async write(path: string, content: string | Uint8Array): Promise<void> {
      const type = typeof content !== "string" ? "application/octet-stream" : path.endsWith(".json") ? "application/json" : "text/markdown";
      await call("PUT", `/files/${encode(path)}`, { body: content, type });
    },
    async saveQualification(tender: string, id: string, report: { report: string; sources: string[] }): Promise<{ path: string; metering: string }> {
      const path = `/tenders/${encodeURIComponent(tender)}/qualifications/${encodeURIComponent(id)}`;
      return (await call("PUT", path, { body: JSON.stringify(report), type: "application/json" })).json();
    },
    /** POST /tenders creates the id, the row and tenders/<id>/tender.md; we then write its content. */
    async createTender(title: string, content: (id: string) => string): Promise<{ id: string; path: string }> {
      const created = await (await call("POST", "/tenders", { body: JSON.stringify({ title }), type: "application/json" })).json();
      const id = String(created.id);
      const path = created.path ?? `tenders/${id}/tender.md`;
      await this.write(path, content(id));
      return { id, path };
    },
  };
}

export type FileApi = ReturnType<typeof fileApi>;
