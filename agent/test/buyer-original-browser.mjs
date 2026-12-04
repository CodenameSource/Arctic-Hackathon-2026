import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { serveChemnitzFixture } from "./chemnitz-form-fixture.mjs";
const {server,url,writes}=await serveChemnitzFixture();
let browser;
const notice="https://buyer.example.org/agreement", supplier="https://buyer.example.org/selection", pack=notice+".zip";
const title="Synthetic selection questionnaire.pdf", id="a".repeat(32), pdf=Buffer.from("%PDF-1.6 synthetic original");
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 for(const width of [1440,390]) {
  const page=await browser.newPage({viewport:{width,height:900}});
  let reads=0;
  await page.route("**/*",route=>{
    const u=new URL(route.request().url());if(u.origin!==url)return route.abort();
    if(u.pathname==="/v1/tenders/other/buyer-documents")return route.fulfill({json:{notice,status:"found",documents:[{title,url:pack,via:notice,originalId:id}],portals:[{title:"Open supplier portal",url:supplier,via:notice,supplier:true}]}});
    if(u.pathname==="/v1/tenders/other/buyer-documents/original/"+id){
     assert.equal(route.request().method(),"GET");
     reads++;
     return route.fulfill({json:{title,pdf:pdf.toString("base64")}});
    }
    return route.continue();
  });
  await page.goto(url+"/#/tenders/other");
  await page.getByRole("button",{name:"Review internal draft",exact:true}).waitFor();
  assert.equal(await page.getByRole("link",{name:"Review form",exact:true}).count(),0);
  await page.locator("details.bd-requirements summary").click();
  assert.equal(await page.getByRole("link",{name:"Open supplier portal"}).getAttribute("href"),supplier);
  const downloading=page.waitForEvent("download");
  await page.getByRole("button",{name:"Download original: "+title}).click();
  const file=await downloading;
  assert.equal(file.suggestedFilename(),title);
  assert.deepEqual(await readFile(await file.path()),pdf);
  assert.equal(reads,1);
  assert.equal(await page.getByRole("button",{name:"Save draft",exact:true}).count(),0);
  await page.close();
 }
 assert.deepEqual(writes,[]);
 console.log("Desktop/mobile source-backed questionnaire download, separate portal and internal draft; exact PDF bytes only, no editable claims/writes");
} finally {await browser?.close();server.close();}
