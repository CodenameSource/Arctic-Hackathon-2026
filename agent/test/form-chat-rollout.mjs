import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { serveChemnitzFixture } from "./chemnitz-form-fixture.mjs";

const wide=process.env.TENDER_ROLLOUT_MODE==="all";
const {url,server,prompts,writes}=await serveChemnitzFixture(0,{pilot:false,form:true,wide});
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.route("**/*",route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  await page.goto(url+"/#/tenders/chemnitz");
  await page.getByRole("heading",{name:"AI inference service with an OpenAI-compatible API"}).waitFor();
  const opener=page.locator(".ct-dock-open");
  const dock=page.getByRole("complementary",{name:"Agent chat"});
  const composer=dock.getByRole("textbox",{name:"Message"});
  if (wide) {
    await opener.click();
    await composer.fill("What’s this tender about?");
    await composer.press("Enter");
    await dock.getByText("[Preview] No live agent is connected to this local preview.",{exact:true}).waitFor();
    assert.equal(prompts.at(-1)?.path,"/agent/chat");
    await dock.getByRole("button",{name:"Minimize chat"}).click();
  } else assert.equal(await opener.count(),0);
  await page.goto(url+"/#/tenders/other/official-form");
  await page.getByRole("heading",{name:"AI inference service with an OpenAI-compatible API"}).waitFor();
  assert.equal(await opener.count(),0,"No guarded agent for an unsupported form route");
  await page.goto(url+"/#/tenders/chemnitz/official-form?section=versicherungen");
  await opener.click();
  await dock.getByText("Draft included",{exact:true}).waitFor();
  await composer.fill("Set insurer to Example Insurance and first coverage amount to €2m");
  await composer.press("Enter");
  await dock.getByRole("button",{name:"Apply to draft"}).click();
  await dock.getByText("Added to draft. Not saved.").waitFor();
  assert.equal(prompts.at(-1)?.path,"/agent/form-review");
  assert.equal(await page.locator("#f-ins").inputValue(),"Example Insurance");
  assert.equal(await page.getByRole("textbox",{name:"Versicherungssumme (1): Betrag"}).inputValue(),"€2m");
  assert.deepEqual(writes,[]);
  console.log(wide ? "Workspace rollout (non-pilot) and guarded Chemnitz proposal/Apply passed." : "Form-only rollout (non-pilot), unsupported page denial and guarded Chemnitz proposal/Apply passed.");
} finally { await browser?.close();server.close(); }
