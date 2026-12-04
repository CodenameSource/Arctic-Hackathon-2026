import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { serveChatFixture } from "./agent-dock-fixture.mjs";

const { server, calls, url } = await serveChatFixture();
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  for (const width of [1440, 1220, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    await page.route("**/*", (request) => new URL(request.request().url()).origin === url ? request.continue() : request.abort());
    await page.goto(url + "/#/tenders/chemnitz");
    const trigger = page.locator(".ct-dock-open").and(page.getByRole("button", { name: "Ask agent", exact: true }));
    await trigger.click();
    const dock = page.getByRole("complementary", { name: "Agent chat" });
    const composer = dock.getByRole("textbox", { name: "Message" });
    await dock.getByText("Tender · City of Chemnitz", { exact: true }).waitFor();
    assert.equal(await trigger.count(), 0, "the open dock has one minimize control");
    const box = await dock.getByRole("button", { name: "Send", exact: true }).boundingBox();
    assert.ok(box && box.y + box.height <= 844 && box.x + box.width <= width, `composer clipped at ${width}px`);
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/chat-dock-${width}.png`, animations:"disabled"});
    const countBefore = calls.filter((entry) => entry.body).length;
    await dock.getByRole("button", { name: "Summarize this tender" }).click();
    assert.equal(await composer.inputValue(), "Summarize this tender");
    assert.equal(calls.filter((entry) => entry.body).length, countBefore, "starter must not send");
    await composer.fill("A: What is missing?");
    await composer.press("Enter");
    await page.evaluate(() => { location.hash = "/tenders/other"; });
    await dock.getByText("Tender · City of Leipzig", { exact: true }).waitFor();
    await composer.fill("Draft for B");
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
    await dock.getByText("No tender", { exact: true }).waitFor();
    assert.equal(await composer.inputValue(), "Draft for B");
    await dock.getByText("[Preview] Answer for chemnitz.", { exact: true }).waitFor();
    await dock.getByText("You · Tender · City of Chemnitz", { exact: true }).waitFor();
    const sent = calls.filter((entry) => entry.body);
    assert.deepEqual(sent.at(-1).body.context, { page: "tender", tender: "chemnitz" });
    assert.equal(sent.at(-1).body.text, "A: What is missing?");
    await composer.press("Escape");
    assert.equal(await dock.count(), 0);
    await trigger.and(page.locator(":focus")).waitFor();
    await trigger.click();
    assert.equal(await composer.inputValue(), "Draft for B");
    await composer.fill("General question");
    await dock.getByRole("button", { name: "Send", exact: true }).click();
    await dock.getByText("[Preview] Answer for settings.", { exact: true }).waitFor();
    assert.deepEqual(calls.filter((entry) => entry.body).at(-1).body.context, { page: "settings" });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    await page.close();
  }
  const gated = await serveChatFixture(0, {pilot:false});
  try {
    const page = await browser.newPage({ viewport: {width:390,height:844} });
    await page.route("**/*", (request) => new URL(request.request().url()).origin === gated.url ? request.continue() : request.abort());
    await page.goto(gated.url + "/#/tenders/chemnitz");
    await page.getByRole("heading", { name:"AI inference service with an OpenAI-compatible API" }).waitFor();
    assert.equal(await page.locator(".ct-dock-open, .ct-dock").count(),0);
    await page.close();
  } finally { gated.server.close(); }
  console.log("Desktop and mobile: site nav, draft, history, send-time context, focus, collapse and reopen passed.");
} finally {
  await browser?.close();
  server.close();
}
