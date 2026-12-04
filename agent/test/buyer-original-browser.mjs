import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { serveChemnitzFixture } from "./chemnitz-form-fixture.mjs";

const {server,url}=await serveChemnitzFixture();
const source="https://www.gca.gov.uk/agreements/RM6200";
const supplier="https://supplierregistration.cabinetoffice.gov.uk/";
const pack=source;
const title="Attachment 6 - SQ and DPSQ v3.0.pdf", id="a".repeat(32);
const pdf=await readFile(process.env.BUYER_PDF);
const {createHash}=await import("node:crypto");
const digest=createHash("sha256").update(pdf).digest("hex");
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  for(const width of [1440,390]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    let draft=null,saves=0;
    page.on("pageerror",error=>console.error(error));
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url());if(u.origin!==url)return route.abort();
      if(u.pathname==="/v1/tenders") {
        const response=await route.fetch();
        const fixture=await response.json();
        for(const tender of fixture.tenders) if(tender.id==="other")
          tender.md=tender.md.replace(/^title:.*$/m,"title: Artificial Intelligence (AI) (RM6200)")
            .replace(/^buyer:.*$/m,"buyer: Government Commercial Agency")
            .replace(/^source:.*$/m,`source: {url: "${source}"}`)
            .replace(/- name: "Declaration on exclusion grounds[^"]+"/, '- name: "Selection questionnaire"');
        return route.fulfill({response,json:fixture});
      }
      if(u.pathname==="/v1/tenders/other/buyer-documents")return route.fulfill({json:{notice:source,status:"found",documents:[{title,url:pack,via:source,originalId:id}],portals:[{title:"Open supplier portal",url:supplier,via:source,supplier:true}]}});
      if(u.pathname==="/v1/tenders/other/buyer-documents/original/"+id){
        if(route.request().method()==="PUT") {
          const body=route.request().postDataJSON(); assert.equal(body.digest,digest);assert.equal(body.revision,null);
          assert.deepEqual(Object.values(body.answers),["QA ONLY","United Kingdom","29","11","2026"]);
          saves++;draft={revision:"synthetic-revision",answers:body.answers};
          return route.fulfill({json:draft});
        }
        return route.fulfill({json:{title,source:pack,portal:supplier,digest,pdf:pdf.toString("base64"),draft,oldDraft:false}});
      }
      return route.continue();
    });
    await page.goto(url+"/#/tenders/other");
    assert.equal(await page.locator("details.bd-requirements").getAttribute("open"),null);
    await page.getByRole("link",{name:"Review form",exact:true}).click();
    await page.locator(".cf-document .bar").waitFor();
    await page.getByText("Full name of your company",{exact:true}).waitFor();
    const company=page.getByRole("region",{name:"Buyer PDF page 3"}).getByLabel("Full name of your company",{exact:true});
    await company.waitFor({timeout:8000});
    await page.getByRole("heading",{name:"4. Please enter your organisation details."}).waitFor();
    await page.getByRole("region",{name:"Buyer PDF page 4"}).getByLabel("Registered company number (8 digits)",{exact:true}).waitFor({timeout:8000});
    const details = page.getByRole("region",{name:"Buyer PDF page 4"});
    const country = details.getByLabel("Country",{exact:true});
    const day = details.getByLabel("Day (DD)",{exact:true}), month = details.getByLabel("Month (MM)",{exact:true});
    const year = details.getByLabel("Year (YYYY)",{exact:true});
    assert.equal(await country.count(),1);
    assert.equal(await details.getByText("Select a country",{exact:true}).count(),0);
    await day.waitFor();
    assert.equal(await day.getAttribute("inputmode"),"numeric");
    assert.equal(await day.getAttribute("maxlength"),"2");
    assert.equal(await year.getAttribute("maxlength"),"4");
    assert.equal(await details.getByText("Complete in buyer portal",{exact:true}).count(),0);
    await details.getByRole("heading",{name:"5. Confirm any registered numbers against your organisation."}).waitFor();
    await details.getByText("A company that directly owns more than 50% of your organisation.",{exact:true}).waitFor();
    assert.equal(await page.getByRole("region",{name:"Buyer PDF page 3"}).getByText(/Where applicable/).count(),0);
    await page.getByRole("complementary",{name:"Buyer guidance for page 3"}).getByText(/Where applicable.*Dun & Bradstreet/).waitFor();
    await page.locator(".cf-document .bar .src .td-label").getByText("Government Commercial Agency",{exact:false}).waitFor();
    assert.equal(await details.getByRole("combobox").count(),0);
    assert.equal(await page.locator("canvas").count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.equal(await page.getByRole("link",{name:"Supplier portal"}).getAttribute("href"),supplier);
    assert.equal(await page.getByRole("button",{name:"Save draft"}).isEnabled(),false);
    await company.fill("QA ONLY");
    await country.fill("United Kingdom");
    await day.fill("29"); await month.fill("11"); await year.fill("2026");
    assert.equal(saves,0);
    await page.getByRole("button",{name:"Save draft"}).click();
    await page.getByText("Draft saved.",{exact:true}).waitFor();
    assert.equal(saves,1);
    const downloading=page.waitForEvent("download");
    await page.getByRole("button",{name:"Download official PDF"}).click();
    const file=await downloading;
    assert.deepEqual(await readFile(await file.path()),pdf);
    await page.reload();
    await company.waitFor();
    assert.equal(await company.inputValue(),"QA ONLY");
    assert.equal(await country.inputValue(),"United Kingdom");
    assert.equal(await day.inputValue(),"29");
    assert.equal(await month.inputValue(),"11");
    assert.equal(await year.inputValue(),"2026");
    await details.evaluate(el=>{
      const sticky=document.querySelector(".cf-document .bar").getBoundingClientRect().height;
      window.scrollTo(0,el.getBoundingClientRect().top+window.scrollY-sticky-14);
    });
    const fieldRects=await Promise.all([country,day,month,year].map(field=>field.boundingBox()));
    assert.ok(fieldRects.every(rect=>rect&&rect.y>0&&rect.y+rect.height<900));
    await page.screenshot({path:`/tmp/ct-rm6200-format-${width}.png`});
    await page.close();
  }
  if (process.env.BUYER_SECOND_PDF) {
    const second=await readFile(process.env.BUYER_SECOND_PDF);
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    await page.route("**/*",route=>{
      const u=new URL(route.request().url());if(u.origin!==url)return route.abort();
      if(u.pathname==="/v1/tenders/other/buyer-documents/original/"+id)
        return route.fulfill({json:{title:"SF1449-21.pdf",source:pack,digest:createHash("sha256").update(second).digest("hex"),pdf:second.toString("base64"),draft:null,oldDraft:false}});
      return route.continue();
    });
    await page.goto(url+"/#/tenders/other/official-form?original="+id);
    await page.locator(".cf-document").getByRole("heading",{name:"SF1449-21.pdf"}).waitFor();
    await page.getByText("12. DISCOUNT TERMS",{exact:true}).waitFor();
    await page.getByRole("region",{name:"Buyer PDF page 2"}).getByText(/STANDARD FORM 1449/).first().waitFor({timeout:8000});
    assert.equal(await page.getByRole("textbox",{name:/signature|sign here/i}).count(),0);
    assert.equal(await page.locator("canvas").count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.equal(await page.getByRole("button",{name:"Save draft"}).isEnabled(),false);
    await page.close();
  }
  console.log("Desktop and mobile: real buyer wording and input boxes, exact PDF download, Chemnitz layout, manual draft save and reload");
} finally {await browser?.close();server.close();}
