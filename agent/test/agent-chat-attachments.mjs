import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { fixtureOwner, fixtureOther, fixtureForeignDoc, serveChemnitzFixture } from "./chemnitz-form-fixture.mjs";

const { server, calls, files, rows, writes, prompts, url } = await serveChemnitzFixture(0, { withDocuments: true, pilot: false, wide: true, form: true });
const folder = "/v1/tenders/chemnitz/workspace-documents";
const attachment = "owner/tenders/chemnitz/workspace-document-links.json";
const docName = "Register extract.pdf";
const expected = "Trade register extract";
const call = (path, token = fixtureOwner, method = "GET", data) => fetch(url + path, {
  method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  body: data === undefined ? undefined : JSON.stringify(data),
});

let browser;
try {
  process.env.TENDER_CHAT_ATTACHMENTS = "";
  assert.equal((await call(folder)).status,404,"Feature defaults off even in enabled chat workspaces");
  process.env.TENDER_CHAT_ATTACHMENTS = "on";
  assert.equal((await call(folder + "/" + fixtureForeignDoc, fixtureOwner, "PUT", { requirement: null })).status, 404);
  assert.equal((await call("/v1/files/" + attachment.replace("owner/", ""))).status, 403);
  assert.equal((await call("/v1/tenders/unknown/workspace-documents")).status, 404);
  assert.equal((await call(folder, "bogus")).status, 401);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [1440,390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    let failOnce = true;
    await page.route("**/*", (request) => {
      const parsed = new URL(request.request().url());
      if (parsed.origin !== url) return request.abort();
      if (failOnce && request.request().method() === "PUT" && parsed.pathname.startsWith(folder+"/")) {
        failOnce = false;
        return request.fulfill({ status: 502, json: { error: { code: "fixture_retry" } } });
      }
      return request.continue();
    });
    const uploadStart = calls.filter(({ path, method }) => path === "/v1/documents" && method === "POST").length;
    const chatStart = prompts.length;
    await page.goto(url + "/#/tenders/chemnitz");
    const trigger = page.locator(".ct-dock-open").and(page.getByRole("button", { name: "Ask agent", exact:true }));
    await trigger.click();
    const dock = page.getByRole("complementary", { name: "Agent chat" });
    const clip = dock.getByRole("button", { name: "Attach completed document" });
    const composer = dock.getByRole("textbox", { name: "Message" });
    const chip = dock.getByLabel("Pending attachment");
    const selectFile = async () => {
      const choosing = page.waitForEvent("filechooser");
      await clip.click();
      await (await choosing).setFiles({ name: docName, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.0 synthetic attachment bytes") });
      await chip.getByText(docName).waitFor();
    };
    await composer.fill("Message I have not sent.");
    await selectFile();
    assert.equal(await chip.getByLabel("Relevant to").inputValue(), "");
    await dock.getByRole("button", {name:"Remove pending attachment"}).click();
    assert.equal(await chip.count(),0);
    await selectFile();
    await chip.getByRole("button", {name:"Use suggestion"}).click();
    assert.equal(await chip.getByLabel("Relevant to").inputValue(),expected);
    const submit = dock.getByRole("button", {name:"Attach file", exact:true});
    await page.evaluate(()=>{location.hash="/tenders/other"});
    await chip.getByText("Return to this tender to attach the file, or remove it.").waitFor();
    assert.equal(await submit.isEnabled(),false);
    assert.equal(calls.filter(({path,method})=>path==="/v1/documents"&&method==="POST").length,uploadStart);
    await page.evaluate(()=>{location.hash="/tenders/chemnitz"});
    await composer.press("Enter");
    assert.equal(calls.filter(({path,method})=>path==="/v1/documents"&&method==="POST").length,uploadStart);
    await submit.click();
    await dock.getByRole("alert").getByText("File uploaded. Retry linking without uploading it again.").waitFor();
    await submit.click();
    await dock.getByText(/Attached · Tender · City of Chemnitz/).waitFor();
    assert.equal(await composer.inputValue(),"Message I have not sent.");
    assert.equal(prompts.length,chatStart,"No metadata or file content was sent to the agent");
    assert.equal(calls.filter(({path,method})=>path==="/v1/documents"&&method==="POST").length,uploadStart+1);
    assert.equal((await (await call("/v1/tenders/other/workspace-documents")).json()).links.length,0);
    assert.equal((await (await call(folder,fixtureOther)).json()).links.length,0);
    const linked = (await (await call(folder)).json()).links[0];
    assert.equal(linked.requirement,expected);
    const row = rows.get(linked.documentId);
    assert.equal(row.name,docName);
    assert.equal(row.kind,"register_extract");
    assert.equal(writes.filter((key)=>key===`owner/${row.path}`).length,1);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true);
    const writesBeforeRetry = writes.length;
    assert.equal((await call(folder + "/" + row.id, fixtureOwner, "PUT", { requirement: expected })).status, 204);
    assert.equal(writes.length,writesBeforeRetry,"Retrying completed link writes nothing");
    assert.equal((await call(folder + "/" + row.id, fixtureOwner, "PUT", { requirement: "Nonexistent requirement" })).status, 400);
    const fresh = await browser.newPage({ viewport: { width, height: 844 } });
    await fresh.route("**/*", (request) => new URL(request.request().url()).origin === url ? request.continue() : request.abort());
    await fresh.goto(url + "/#/tenders/chemnitz");
    await fresh.locator(".ct-dock-open").click();
    await fresh.getByText("Attached documents (1)", { exact:true }).click();
    await fresh.getByRole("button",{name:"Unlink " + docName}).waitFor();
    assert.equal(await fresh.getByText(expected,{exact:true}).count() >= 1,true);
    await fresh.close();
    await dock.getByRole("button", {name:"Unlink file"}).click();
    await dock.getByText("The workspace copy was kept.").waitFor();
    assert.equal(files.has(`owner/${row.path}`),true);
    assert.equal(rows.has(row.id),true);
    assert.equal((await (await call(folder)).json()).links.length,0);
    await composer.fill("General question after attachment.");
    await dock.getByRole("button", {name:"Send",exact:true}).click();
    await dock.getByText("[Preview] No live agent is connected to this local preview.",{exact:true}).waitFor();
    assert.doesNotMatch(prompts.at(-1).text,/Register extract\.pdf|synthetic attachment bytes/);
    await page.close();
  }
  const sameKey = "fixture-upload-retry";
  const sendUpload = () => {
    const data = new FormData();
    data.set("file", new File(["synthetic bytes"], "retry.txt"));
    data.set("kind","other");
    return fetch(url+"/v1/documents", {method:"POST", headers:{authorization:`Bearer ${fixtureOwner}`,"idempotency-key":sameKey},body:data});
  };
  const repeats = await Promise.all([sendUpload(),sendUpload()]);
  assert.deepEqual(repeats.map((response)=>response.status).sort(),[200,201]);
  const [first, second] = await Promise.all(repeats.map((response)=>response.json()));
  assert.equal(first.id,second.id,"Concurrent identical retries share a single document ID");
  assert.equal(writes.filter((key)=>key===`owner/${first.path}`).length,1);
  assert.equal(files.has("owner/tenders/chemnitz/deal.json"),false);
  assert.ok(writes.every((path)=>path === attachment || path.startsWith("owner/documents/")));
  console.log("Desktop/mobile inline attachment: pin, remove, explicit relevance, upload-once retry, no agent transmission, unlink keeps workspace file, and org isolation passed.");
} finally {
  await browser?.close();
  server.close();
}
