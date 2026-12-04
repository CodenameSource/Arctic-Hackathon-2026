import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { serveChemnitzFixture } from "./chemnitz-form-fixture.mjs";

const { server, url } = await serveChemnitzFixture();
const portal = "https://creem.io/portal/cust_fixture?token=synthetic";
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [1440,390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    let mode = "live", status = "active", accessEndsAt = null, portalOn = true, failPortal = true, portalCalls = 0;
    await page.route("**/*", (request) => {
      const current = new URL(request.request().url());
      if (current.href === portal) return request.fulfill({ contentType:"text/html", body:"<h1>Synthetic hosted Creem portal</h1>" });
      if (current.origin !== url) return request.abort();
      if (current.pathname === "/v1/onboarding") return request.fulfill({json:{
        org:{id:"owner",name:"Synthetic workspace"},complete:true,whatsapp:"+15555555555",
        billing:{status,accessEndsAt,mode,portal:portalOn,paid:status!=="canceled",paywall:false,
          price:"€49 / month",checkout:"POST /v1/billing/checkout"},
      }});
      if (current.pathname === "/v1/keys") return request.fulfill({json:{keys:[]}});
      if (current.pathname === "/v1/billing/portal") {
        assert.equal(request.request().method(),"POST");
        portalCalls++;
        if (failPortal) return request.fulfill({status:502,json:{error:{message:"Could not open subscription management."}}});
        return request.fulfill({ json:{portal_url:portal} });
      }
      return request.continue();
    });
    await page.goto(url+"/#/settings");
    const manage = page.getByRole("button",{name:"Manage subscription"});
    await manage.waitFor();
    assert.equal(await page.getByText("Billing by CREEM",{exact:true}).isVisible(),true);
    assert.equal(await page.getByText(/Access ends \d/).count(),0);
    assert.equal(await page.getByText(/Cancel renewal|Access continues/).count(),0);
    await manage.click();
    await page.getByRole("alert").getByText("Couldn’t open Creem. Try again.").waitFor();
    failPortal = false;
    await manage.click();
    await page.getByRole("heading",{name:"Synthetic hosted Creem portal"}).waitFor();
    assert.equal(portalCalls,2);
    status = "scheduled_cancel";
    accessEndsAt = "2026-12-20T05:30:25.123Z";
    mode = "test";
    await page.goBack();
    await page.getByText("Access ends 20 Dec 2026",{exact:true}).waitFor();
    assert.equal(await page.getByText("Cancellation scheduled",{exact:true}).count(),0);
    assert.equal(await page.getByText("Billing by CREEM · Test mode",{exact:true}).isVisible(),true);
    assert.equal(await manage.isEnabled(),true);
    assert.equal(await page.getByRole("button",{name:"Renew",exact:true}).count(),0);
    accessEndsAt = null;
    await page.reload();
    await page.getByText("Cancellation scheduled",{exact:true}).waitFor();
    assert.equal(await page.getByText(/Access ends \d/).count(),0);
    status = "canceled";
    portalOn = false;
    await page.reload();
    await page.getByText("Ended",{exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"Renew",exact:true}).isVisible(),true);
    assert.equal(await manage.count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1),true);
    await page.close();
  }
  console.log("Settings desktop/mobile: owner management, portal error/retry, hosted navigation, verified return date, and renewal state passed.");
} finally {
  await browser?.close();
  server.close();
}
