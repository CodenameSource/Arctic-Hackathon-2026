import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium } from "playwright-core";
import { serveChemnitzFixture, fixtureOwner, fixtureOther } from "./chemnitz-form-fixture.mjs";

const { server, url, files, writes } = await serveChemnitzFixture();
let browser, apiServer;
const notice = "https://contracting.example.org/tender/123";
try {
  const { handler } = await import("../../api/server.ts");
  apiServer = createServer(handler).listen(0, "127.0.0.1");
  await once(apiServer, "listening");
  const apiUrl = `http://127.0.0.1:${apiServer.address().port}/v1/tenders/other/buyer-documents`;
  const call = (token, method = "GET") => fetch(apiUrl, { method, headers: token ? {authorization:`Bearer ${token}`} : {} });
  assert.equal((await call()).status, 401);
  assert.equal((await call(fixtureOther)).status, 404);
  assert.equal((await call(fixtureOwner, "PUT")).status, 404);
  const old = files.get("owner/tenders/other/tender.md");
  files.set("owner/tenders/other/tender.md", old.replaceAll("https://", "http://"));
  const absent = await call(fixtureOwner);
  assert.equal(absent.status, 200);
  assert.deepEqual(await absent.json(), {notice:null,documents:[],portals:[],status:"missing"});
  files.set("owner/tenders/other/tender.md", old);

  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  for (const width of [1440,390]) {
    const page = await browser.newPage({viewport:{width,height:900}});
    const requests = [];
    let status = "found";
    await page.route("**/*",route => {
      const requested = new URL(route.request().url());
      if(requested.origin !== url) return route.abort();
      if(requested.pathname !== "/v1/tenders/other/buyer-documents") return route.continue();
      requests.push(route.request().method());
      return route.fulfill({ json:{
        notice, status,
        documents: status === "found" ? Array.from({length:5}, (_,i) => ({title:i ? `Official file ${i+1}` : "Bidder response guide (PDF)",url:notice+(i ? `/file-${i+1}.docx` : "/response-guide.pdf"),via:notice})) : [],
        portals: status === "limited" ? [{title:"Procurement documents",url:notice+"/docs",via:notice}] : [],
      } });
    });
    const sent = page.waitForRequest((req) => req.url().endsWith("/v1/tenders/other/buyer-documents"));
    await page.goto(url+"/#/tenders/other");
    await sent;
    const section = page.locator("details.bd-requirements");
    const disclosure = section.locator("summary");
    await disclosure.waitFor();
    assert.equal(await section.evaluate((e) => e.open),false,"Disclosure starts collapsed after automatic GET");
    assert.equal(await section.getByRole("listitem").count(),0);
    assert.equal(await section.getByText("Checking buyer documents…").isVisible(),false);
    await disclosure.focus();
    await page.keyboard.press("Enter");
    await section.getByRole("listitem").first().waitFor();
    await disclosure.click();
    assert.equal(await section.evaluate((e) => e.open),false);
    await disclosure.click();
    assert.deepEqual(requests,["GET"],"Expanding and collapsing don't trigger new discovery");
    assert.match(await section.locator("xpath=ancestor::*[contains(concat(' ', normalize-space(@class), ' '), ' td-win ')][1]").locator('.td-win-title').innerText(),/requirements/i);
    assert.equal(await section.getByRole("listitem").count(),3);
    assert.equal(await section.getByRole("link",{name:"Open original: Bidder response guide (PDF)",exact:true}).getAttribute("href"),notice+"/response-guide.pdf");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
    await section.getByRole("link",{name:"Show all 5"}).click();
    await page.getByRole("heading",{name:"Buyer documents",exact:true}).waitFor();
    assert.equal(await page.getByRole("link",{name:"Open notice"}).getAttribute("href"),notice);
    assert.equal(await page.getByRole("link",{name:"Bidder response guide (PDF)"}).getAttribute("href"),notice+"/response-guide.pdf");
    assert.equal(await page.getByRole("button",{name:"Save draft"}).count(),0);
    assert.equal(await page.getByRole("textbox").count(),0);
    assert.deepEqual(requests,["GET"]);
    await page.getByRole("link",{name:"Back to tender"}).click();
    assert.equal(await section.evaluate((e) => e.open),false,"Returning starts collapsed again");
    await disclosure.click();
    await page.getByRole("link",{name:"Show all 5",exact:true}).click();
    await page.getByRole("link",{name:"Bidder response guide (PDF)"}).waitFor();
    assert.deepEqual(requests,["GET"],"Reentry does not repeat discovery");
    status = "limited";
    await page.reload();
    await page.getByText("Some buyer pages couldn’t be checked.",{exact:false}).waitFor();
    await page.getByRole("link",{name:"Procurement documents"}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
    await page.getByRole("link",{name:"Back to tender"}).click();
    assert.equal(await section.evaluate((e) => e.open),false);
    await disclosure.click();
    await page.getByText("No document links found.",{exact:true}).waitFor();
    await section.getByRole("link",{name:"Open notice"}).waitFor();
    await page.goto(url+"/#/tenders/chemnitz/official-form?section=technik");
    await page.locator("#f-tech").waitFor();
    await page.getByRole("button",{name:"Save draft"}).waitFor();
    assert.deepEqual(requests,["GET","GET"]);
    await page.close();
  }
  assert.deepEqual(writes,[]);
  console.log("OK: authenticated route, workspace isolation, no writes, automatic discovery before keyboard/pointer disclosure, collapsed default/reentry, three originals and overflow, deduped reentry, originals only, portal fallback, desktop/mobile, curated Chemnitz unchanged");
} finally {
  await browser?.close();
  apiServer?.close();
  server.close();
}
