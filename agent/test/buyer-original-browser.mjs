import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { pdf as syntheticPdf } from "./synthetic-register-pdf.mjs";
import { serveChemnitzFixture } from "./chemnitz-form-fixture.mjs";
const {server,url,writes}=await serveChemnitzFixture();
let browser;
const notice="https://buyer.example.org/agreement", supplier="https://buyer.example.org/selection", pack=notice+".zip";
const title="Synthetic selection questionnaire.pdf", id="a".repeat(32), pdf=syntheticPdf("Synthetic Buyer Original"), digest="a".repeat(64);
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 for(const width of [1440,390]) {
  const page=await browser.newPage({viewport:{width,height:900}});
  let reads=0, saves=0, draft=null;
  await page.route("**/*",route=>{
    const u=new URL(route.request().url());if(u.origin!==url)return route.abort();
    if(u.pathname==="/v1/tenders/other/buyer-documents")return route.fulfill({json:{notice,status:"found",documents:[{title,url:pack,via:notice,originalId:id}],portals:[{title:"Open supplier portal",url:supplier,via:notice,supplier:true}]}});
    if(u.pathname==="/v1/tenders/other/buyer-documents/original/"+id){
     if(route.request().method()==="PUT") {
       const body=route.request().postDataJSON(); assert.equal(body.digest,digest);assert.equal(body.page,1);assert.equal(body.text,"Draft answer from reviewer");assert.equal(body.revision,null);
       saves++;draft={revision:"synthetic-revision",notes:{1:{text:body.text,quote:body.quote}}};
       return route.fulfill({json:draft});
     }
     assert.equal(route.request().method(),"GET");reads++;
     return route.fulfill({json:{title,source:pack,via:notice,portal:supplier,digest,pdf:pdf.toString("base64"),draft,oldDraft:false}});
    }
    return route.continue();
  });
  await page.goto(url+"/#/tenders/other");
  await page.getByRole("button",{name:"Review internal draft",exact:true}).waitFor();
  assert.equal(await page.getByRole("link",{name:"Review form",exact:true}).count(),0);
  await page.locator("details.bd-requirements summary").click();
  assert.equal(await page.getByRole("link",{name:"Open supplier portal"}).getAttribute("href"),supplier);
  await page.getByRole("link",{name:"Review original: "+title}).click();
  await page.getByRole("heading",{name:title}).waitFor();
  await page.waitForFunction(()=>document.querySelector(".cpdf-text")?.textContent?.includes("Synthetic Buyer Original"));
  assert.equal(await page.getByRole("link",{name:"Open source"}).getAttribute("href"),pack);
  const original=page.getByRole("navigation",{name:"PDF pages"});
  assert.match(await original.innerText(),/Page 1 of 1/);
  const notes=page.getByLabel("Answer or note");
  assert.equal(await page.getByRole("button",{name:"Save note"}).isEnabled(),false);
  await notes.fill("Draft answer from reviewer");
  assert.equal(saves,0);
  await page.getByRole("button",{name:"Save note"}).click();
  await page.getByText("Saved to this workspace.",{exact:true}).waitFor();
  assert.equal(saves,1);
  const downloading=page.waitForEvent("download");
  await page.getByRole("button",{name:"Download original"}).click();
  const file=await downloading;
  assert.equal(file.suggestedFilename(),title);
  assert.deepEqual(await readFile(await file.path()),pdf);
  await page.reload();
  await page.waitForFunction(()=>document.querySelector(".cpdf-text")?.textContent?.includes("Synthetic Buyer Original"));
  assert.equal(await notes.inputValue(),"Draft answer from reviewer");
  assert.equal(reads,2);
  assert.equal(await page.getByRole("button",{name:"Save draft",exact:true}).count(),0);
  await page.close();
 }
 assert.deepEqual(writes,[]);
 console.log("Desktop/mobile source-backed questionnaire download, separate portal and internal draft; actual PDF canvas, explicit separate notes and reload, immutable exact PDF bytes");
} finally {await browser?.close();server.close();}
