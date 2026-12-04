import assert from "node:assert/strict";
import { once } from "node:events";
import { chromium } from "playwright-core";
import { serveChemnitzFixture } from "./chemnitz-form-fixture.mjs";
const {server,url,prompts,writes} = await serveChemnitzFixture(0,{pilot:false,form:true,evidence:true});
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  for (const width of [1440,390]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    await page.route("**/*",route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
    await page.goto(url+"/#/tenders/chemnitz/official-form?section=register");
    const field=page.locator("#f-reg");
    await field.waitFor();
    assert.equal(await field.inputValue(),"");
    await page.getByRole("button",{name:"Ask agent",exact:true}).click();
    const dock=page.getByRole("complementary",{name:"Agent chat"});
    const starter=dock.getByRole("button",{name:"Fill from profile & documents",exact:true});
    await starter.focus();
    await starter.press("Enter");
    await dock.getByText(/Sources: Synthetic register.pdf/).waitFor();
    assert.match(prompts.at(-1).text,/Trade register registration number: HRB 482919/);
    assert.equal(prompts.at(-1).latestUserMessage,undefined);
    assert.equal(await field.inputValue(),"");
    await dock.getByRole("button",{name:"Apply to draft",exact:true}).click();
    assert.equal(await field.inputValue(),"HRB 482919");
    await page.reload();
    await field.waitFor();
    assert.equal(await field.inputValue(),"");
    await page.close();
  }
  assert.equal(writes.length,0);
  console.log("Desktop and mobile private-PDF prefill: actual API + PDF parser, exact evidence, keyboard starter, one batch Apply, no persisted changes.");
} finally {
  await browser?.close();
  server.close();
  await once(server,"close");
}
