// Runs the Supabase store against a real project and cleans up after itself.
// Local: supabase start, then
//   node --env-file=<(supabase status -o env | sed 's/^API_URL=/SUPABASE_URL=/;s/^SECRET_KEY=/SUPABASE_SECRET_KEY=/') api/supabase-store.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import * as store from "./supabase-store.ts";

const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const emails = [`a-${run}@example.com`, `b-${run}@example.com`];
const created: string[] = [];

try {
  const a = await store.createOrg(emails[0], `Acme ${run}`, "https://acme.example", "# Acme\n");
  const b = await store.createOrg(emails[1], `Acme ${run}`, "https://acme.example", "# Other\n");
  assert.ok(a && b);
  created.push(a.org, b.org);
  assert.equal(b.org, `${a.org}-2`, "same company name gets a numbered slug");
  assert.equal(await store.createOrg(emails[0].toUpperCase(), "Again", "", ""), undefined, "email taken");

  assert.equal(await store.orgForKey(a.key), a.org);
  assert.equal(await store.orgForKey("tnd_wrong"), undefined);
  assert.deepEqual(await store.getOrg(a.org), { slug: a.org, name: `Acme ${run}`, email: emails[0], searchStarted: undefined });

  assert.equal((await store.readFile(a.org, "profile.md"))?.toString(), "# Acme\n");
  assert.equal((await store.readFile(b.org, "profile.md"))?.toString(), "# Other\n", "orgs don't share files");

  await store.writeFile(a.org, "tenders/t1/tender.md", Buffer.from("# T1\n"));
  await store.writeFile(a.org, "tenders/t1/drafts/cover.md", Buffer.from("Dear buyer"));
  await store.writeFile(a.org, "tenders/t1/tender.md", Buffer.from("# T1 v2\n"));
  assert.equal((await store.readFile(a.org, "tenders/t1/tender.md"))?.toString(), "# T1 v2\n", "write replaces");
  assert.deepEqual((await store.listFiles(a.org, "tenders/")).map((f) => f.path), ["tenders/t1/drafts/cover.md", "tenders/t1/tender.md"]);
  assert.deepEqual((await store.listFiles(a.org)).map((f) => f.path), ["profile.md", "tenders/t1/drafts/cover.md", "tenders/t1/tender.md"]);
  assert.deepEqual(await store.listFiles(b.org, "tenders/"), []);

  const doc = await store.addDocument(a.org, "certificate", "iso.pdf", Buffer.from("%PDF-1.4 test"));
  assert.match(doc.path, /^documents\/[0-9a-f-]{36}\/iso\.pdf$/);
  assert.deepEqual(await store.listDocuments(a.org), [{ ...doc, size: 13 }]);
  assert.deepEqual(await store.listDocuments(b.org), []);

  assert.equal(await store.markSearchStarted(a.org), true);
  assert.equal(await store.markSearchStarted(a.org), false, "only the first time");

  assert.equal(await store.deleteFile(a.org, "tenders/t1"), true, "folder delete");
  assert.deepEqual(await store.listFiles(a.org, "tenders/"), []);
  assert.equal(await store.deleteFile(a.org, "tenders/t1"), false);
  assert.equal(await store.deleteFile(a.org, doc.path), true);
  assert.deepEqual(await store.listDocuments(a.org), [], "documents without a file are hidden");
  assert.equal(await store.readFile(a.org, "nope.md"), undefined);

  console.log("supabase store: ok");
} finally {
  for (const slug of created) {
    const files = await store.listFiles(slug);
    if (files.length) await db.storage.from("org-files").remove(files.map((f) => `${slug}/${f.path}`));
    await db.from("orgs").delete().eq("slug", slug);
  }
  const { data } = await db.auth.admin.listUsers();
  for (const u of data.users.filter((u) => emails.includes(u.email ?? ""))) await db.auth.admin.deleteUser(u.id);
}
