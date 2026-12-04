// Tender-page regression with a simulated agent and an isolated, disk-backed file API.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";
import { fileApi } from "../files.ts";

const app = new URL(process.env.APP ?? "http://127.0.0.1:5183");
assert.ok(["localhost", "127.0.0.1"].includes(app.hostname), "Use a local app");
const dir = await mkdtemp(join(tmpdir(), "qualification-draft-"));
const tender = "tenders/chemnitz/tender.md";
const draft = "tenders/chemnitz/drafts/exclusion-declaration-gwb-123-124.md";
const relative = draft.replace("tenders/chemnitz/", "");
const requirement = "Declaration on exclusion grounds";
const content = "# Exclusion declaration\n\n- [CONFIRM] Check the applicable exclusion grounds with company records.\n";
const tenderMd = ({ reference, note = "Check company records." } = {}) => `---
title: Inference service
buyer: City of Chemnitz
country: DE
deadline: 2099-12-18
reqs:
  - name: ${requirement}
    state: likely
    note: ${JSON.stringify(note)}
    effort: 15 min
    action: {label: Fill it for me, auto: true}
${reference ? `    draft: ${reference}\n` : ""}---
`;
const store = async (path, body) => {
  const target = join(dir, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, body);
};
const listed = () => readdir(dir, { recursive: true, withFileTypes: true })
  .then((entries) => entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1)));
const missing = { error: { code: "not_found", message: "File not found" } };
const workspace = { org: { id: "fixture", name: "Example Workspace" }, complete: true, billing: { paywall: false } };

// Keep the agent's real file client and share the same persisted files between it and the browser mock.
const fetchBefore = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const path = decodeURIComponent(new URL(url).pathname.replace("/v1/files/", ""));
  assert.ok(path === tender || path === draft);
  assert.equal(init.headers["x-org-id"], "fixture");
  if (init.method === "PUT") {
    await store(path, init.body);
    return Response.json({ path });
  }
  const text = await readFile(join(dir, path), "utf8").catch(() => undefined);
  return text === undefined ? Response.json(missing, { status: 404 }) : new Response(text);
};
const files = fileApi("fixture", "http://files.example.test/v1", "fixture-key");

let browser;
try {
  await store(tender, tenderMd());
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.addInitScript(() => localStorage.setItem("tendora.session", JSON.stringify({ access_token: "fixture" })));
  let outcome = "saved";
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== app.origin) return route.abort();
    const path = url.pathname;
    if (!path.startsWith("/v1/")) return route.continue();
    if (path === "/v1/onboarding") return route.fulfill({ json: workspace });
    if (path === "/v1/tenders/chemnitz/buyer-map") return route.fulfill({ json: { map: null, outreach: {}, canResearch: false } });
    if (path === "/v1/tenders") return route.fulfill({ json: {
      tenders: [{ id: "chemnitz", md: await files.read(tender), deal: null, files: await listed() }],
    } });
    if (path === "/v1/agent/chat") {
      const { text } = route.request().postDataJSON();
      assert.match(text, /\[CONFIRM\]/);
      assert.match(text, /Preserve the requirement's state/);
      if (outcome === "failed") return route.fulfill({ status: 502, json: { error: { code: "agent_failed" } } });
      if (outcome === "saved") {
        await files.write(draft, content);
        assert.equal(await files.read(draft), content);
      }
      await files.write(tender, tenderMd({ reference: relative }));
      return route.fulfill({ json: { reply: `Saved to ${relative}` } });
    }
    if (path === `/v1/files/${draft}`) {
      const text = await files.read(draft).catch(() => undefined);
      return text === undefined ? route.fulfill({ status: 404, json: missing })
        : route.fulfill({ contentType: "text/markdown", body: text });
    }
    assert.fail(`Unexpected API call: ${path}`);
  });

  await page.goto(new URL("/#/tenders/chemnitz", app).href);
  const row = page.getByRole("listitem", { includeHidden: true }).filter({ hasText: requirement });
  const fill = row.getByRole("button", { name: "Fill it for me" });
  const review = row.getByRole("button", { name: "Review draft" });
  const dialog = page.getByRole("dialog", { name: requirement });
  const openDraft = async () => {
    await review.click();
    await dialog.getByText(content.split("\n")[2].slice(2), { exact: true }).waitFor();
    assert.equal(await row.isVisible(), true);
    assert.match(await row.textContent(), /To confirm/);
    assert.ok(!(await row.textContent()).includes(relative));
  };

  outcome = "failed";
  await fill.click();
  await page.getByText("Could not prepare or check the draft. Try again.").waitFor();
  outcome = "missing";
  await fill.click();
  await page.getByText("No saved draft was found. Try again.").waitFor();
  assert.equal(await review.count(), 0);

  outcome = "saved";
  await fill.click();
  await page.getByText("Draft ready for review").waitFor();
  await openDraft();
  if (process.env.SHOTS) await page.screenshot({ animations: "disabled", path: join(process.env.SHOTS, "qualification-desktop.png") });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await review.and(page.locator(":focus")).waitFor();
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await openDraft();
  if (process.env.SHOTS) await page.screenshot({ animations: "disabled", path: join(process.env.SHOTS, "qualification-mobile.png") });

  // Old rows already referencing a saved file, and deletion between listing and opening.
  await files.write(tender, tenderMd({ note: `Check [the declaration](${relative}) for unconfirmed facts.` }));
  await page.reload();
  await openDraft();
  await page.keyboard.press("Escape");
  await files.write(tender, tenderMd({ note: `Draft in ${relative}. Company officer must confirm each [CONFIRM] item.` }));
  await page.reload();
  await review.waitFor();
  await rm(join(dir, draft));
  await review.click();
  await page.getByText("This draft is unavailable.", { exact: false }).waitFor();
  await fill.waitFor();
  assert.equal(await review.count(), 0);
  await page.reload();
  await fill.waitFor();
  assert.equal(await review.count(), 0);
  assert.match(await row.textContent(), /Company officer must confirm each \[CONFIRM\] item/);
  assert.doesNotMatch(await row.textContent(), /Draft in|drafts\//);
  console.log("Qualification draft handoff, reload, legacy link, and failure cases passed.");
} finally {
  await browser?.close();
  globalThis.fetch = fetchBefore;
  await rm(dir, { recursive: true, force: true });
}
