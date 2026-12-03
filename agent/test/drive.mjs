// Drives the app like a user, in headless Chromium, one step per run: `node agent/test/drive.mjs <step> [arg]`.
// Steps: login <link> · pick [buyer] · apply [buyer] · wait · approve · point [portal url] · submit · status · shot <route> [name]
// The session is kept in agent/test/.session.json between steps; screenshots go to agent/test/shots/. See agent/test/README.md.
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { LOGIN } from "./portal.mjs";

const HERE = new URL(".", import.meta.url).pathname;
const APP = process.env.APP ?? "http://localhost:5173";
const SESSION = `${HERE}.session.json`, TENDER = `${HERE}.tender`, SHOTS = `${HERE}shots`;
const [step, arg] = process.argv.slice(2);
mkdirSync(SHOTS, { recursive: true });

// Headed: a maximized window the page fills, slowed down to follow. Headless: a fixed viewport for steady screenshots.
const HEADED = !!process.env.HEADED;
const browser = await chromium.launch({ headless: !HEADED, ...(HEADED ? { args: ["--start-maximized"], slowMo: 250 } : {}) });
const ctx = await browser.newContext({ viewport: HEADED ? null : { width: 1400, height: 1000 }, ...(existsSync(SESSION) ? { storageState: SESSION } : {}) });
const page = await ctx.newPage();
const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const tender = () => readFileSync(TENDER, "utf8").trim();
/** A call to our API with the logged-in user's session, from the page. */
const api = (path, init = {}) => page.evaluate(async ([path, init]) => {
  const s = Object.values(localStorage).map((v) => { try { return JSON.parse(v) } catch { return null } }).find((v) => v?.access_token)
  const r = await fetch(path, { ...init, headers: { authorization: `Bearer ${s?.access_token}`, ...(init.headers ?? {}) } })
  const t = await r.text()
  try { return { status: r.status, body: JSON.parse(t) } } catch { return { status: r.status, body: t } }
}, [path, init]);
const sleep = (ms) => page.waitForTimeout(ms);

try {
  if (step !== "login") { await page.goto(`${APP}/#/`); await sleep(1000); }

  if (step === "login") { // the one-time link from `node api/seed.ts <email>`
    await page.goto(arg); await page.waitForURL((u) => u.href.startsWith(APP)); await sleep(2000);
    await ctx.storageState({ path: SESSION });
    console.log("logged in");
  }

  if (step === "pick" || step === "apply") { // the first tender of that buyer that has no deal yet
    const { body } = await api("/v1/tenders");
    const t = body.tenders.find((x) => !x.deal && x.md.includes(arg ?? "City of Chemnitz"));
    if (!t) throw new Error(`no tender without a deal mentions ${arg ?? "City of Chemnitz"}`);
    writeFileSync(TENDER, t.id);
    console.log("picked", t.id, `${APP}/#/tenders/${t.id}`); // pick stops here: click Apply yourself
  }

  if (step === "apply") {
    const t = { id: tender() };
    await page.goto(`${APP}/#/tenders/${t.id}`); await sleep(1500);
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await page.locator("#ap-contact").fill("Jana Example, jana@verda.example");
    await page.getByRole("checkbox").click();
    await page.getByRole("button", { name: "Start application" }).click();
    await sleep(3000); await shot("1-applied");
    console.log("applied", t.id, JSON.stringify((await api(`/v1/files/tenders/${t.id}/deal.json`)).body));
  }

  if (step === "wait") { // until the apply run ended (a few minutes): application.md can appear before the drafts
    const run = (await api(`/v1/files/tenders/${tender()}/deal.json`)).body?.run;
    for (let i = 0; i < 90; i++) {
      const { status, body } = await api(`/v1/agent/runs/${run}`);
      if (status !== 200 || !["running", "waiting"].includes(body?.status)) { console.log("run", status, body?.status); break; }
      await sleep(10_000);
    }
    await page.goto(`${APP}/#/tenders/${tender()}/application`); await sleep(2500); await shot("2-application");
    console.log((await page.locator("main").innerText()).slice(0, 1500));
  }

  if (step === "approve") { // every draft, then Approve all
    await page.goto(`${APP}/#/tenders/${tender()}/application`); await sleep(2500);
    const items = page.locator(".ap-docs li button");
    for (let i = 0; i < await items.count(); i++) {
      await items.nth(i).click(); await sleep(800);
      const approve = page.getByRole("button", { name: "Approve", exact: true });
      if (await approve.count() && await approve.isEnabled()) { await approve.click(); await sleep(1200); console.log("approved", i + 1); }
    }
    await page.getByRole("button", { name: "Approve all" }).click(); await sleep(2000); await shot("3-approved");
    console.log("deal", JSON.stringify((await api(`/v1/files/tenders/${tender()}/deal.json`)).body));
  }

  if (step === "point") { // send the submit job to the mock portal instead of the buyer's real one
    const to = arg ?? "http://127.0.0.1:8795/";
    const path = `/v1/files/tenders/${tender()}/application.md`;
    const md = String((await api(path)).body);
    const out = md.replace(/^where: .*$/m, `where: ${to}`).replace(/https?:\/\/[^\s)"']+/g, (u) => u.startsWith("http://127.0.0.1") ? u : to);
    const r = await api(path, { method: "PUT", body: out });
    console.log("application.md now submits on", to, r.status);
  }

  if (step === "submit") { // Let the agent submit, and answer its questions as the user would
    await page.goto(`${APP}/#/tenders/${tender()}/application`); await sleep(2500);
    const start = page.getByRole("button", { name: /^Let the agent (submit|try again)/ });
    if (await start.count()) await start.first().click(); // else a run is already live: answer its question
    let free = process.env.ANSWER ?? "yes, go on and upload them as they are: this is the mock portal";
    for (let t = 0, k = 0; t < 600; t++) {
      await sleep(2000);
      if (await page.locator(".ap-run").count() === 0 && await page.locator(".ap-ask-you").count() === 0) {
        const body = await page.locator("main").innerText();
        if (/Reference|stopped|finished|lost this run|Can't reach/i.test(body)) break;
      }
      const ask = page.locator(".ap-ask-you");
      if (!(await ask.count())) continue;
      const q = (await ask.innerText()).replace(/\s+/g, " ");
      const confirm = await ask.getByRole("button", { name: "Yes" }).count();
      const secret = (await page.locator("#ap-answer").getAttribute("type").catch(() => null)) === "password";
      await shot(`4-question-${++k}`);
      console.log(`Q${k}${secret ? " (secret)" : ""}${confirm ? " (confirm)" : ""}: ${q.slice(0, 300)}`);
      if (confirm) { await ask.getByRole("button", { name: "Yes" }).click(); console.log("  -> yes"); continue; }
      // Placeholder questions first: they often mention logging in too.
      const a = secret ? (/code|2fa|sms|verif/i.test(q) ? LOGIN.code : LOGIN.pass)
        : /TO FILL|placeholder|complete|yes or no/i.test(q) ? free
        : /code|2fa|sms|verif/i.test(q) ? LOGIN.code : /email|user ?name|login name|account/i.test(q) ? LOGIN.user : free;
      if (a === null) { console.log("  -> a question this script can't answer: answer it in the app"); break; }
      if (a === free) free = null;
      await page.locator("#ap-answer").fill(a);
      await page.getByRole("button", { name: "Send", exact: true }).click();
      console.log(`  -> ${secret ? "[secret]" : a}`);
      await sleep(1500);
    }
    await shot("5-after-submit");
  }

  if (step === "submit" || step === "status") {
    const dir = `/v1/files/tenders/${tender()}`;
    console.log("deal", JSON.stringify((await api(`${dir}/deal.json`)).body));
    console.log("submission.md", String((await api(`${dir}/submission.md`)).body).slice(0, 800));
  }

  if (step === "shot") { await page.goto(`${APP}/#${arg ?? "/"}`); await sleep(2500); await shot(process.argv[4] ?? "shot"); }
} finally {
  await browser.close();
}
