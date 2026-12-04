import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { creemPeriodEnd, creemPortalUrl, subscriptionAccess } from "./creem-cancellation.ts";

test("cancelled subscriptions retain verified access strictly before period end", () => {
  const end = "2026-12-20T05:30:25.123Z";
  for (const status of ["scheduled_cancel","canceled"]) {
    const plan = { plan_status: status, plan_period_end: end };
    assert.deepEqual(subscriptionAccess(plan, Date.parse(end)-1), { status: "scheduled_cancel", paid: true, accessEndsAt: end });
    assert.deepEqual(subscriptionAccess(plan, Date.parse(end)), { status: "canceled", paid: false, accessEndsAt: end });
  }
  assert.deepEqual(subscriptionAccess({plan_status:"scheduled_cancel"}), {status:"scheduled_cancel",paid:true,accessEndsAt:null});
  assert.equal(subscriptionAccess({plan_status:"canceled"}).paid,false);
  assert.equal(subscriptionAccess({plan_status:"unpaid",plan_period_end:"2099-12-12T00:00:00Z"}).paid,false);
  assert.equal(subscriptionAccess({plan_status:"active"}).paid,true);
  assert.equal(creemPeriodEnd("12"),null);
  assert.equal(creemPeriodEnd("2026-12-20T07:30:25.123+02:00"),end);
});

test("customer portal only accepts a Creem HTTPS destination", () => {
  assert.equal(creemPortalUrl("https://creem.io/portal/cust_x?token=fixture"),"https://creem.io/portal/cust_x?token=fixture");
  for (const invalid of ["http://creem.io/portal","https://creem.io.evil.test/portal","https://evilcreem.io/portal",
    "https://creem.io@evil.test/portal","https://bad@creem.io/portal","https://creem.io:8443/portal",null])
    assert.equal(creemPortalUrl(invalid),null);
});

test("owner portal is tenant scoped, never cancels itself, and only signed webhooks update entitlement", async () => {
  const origin = "http://127.0.0.1:56000";
  const product = "prod_fixture";
  const key = "creem_test_fixture";
  const secret = "local-webhook-fixture";
  const ownerId = "a0000000-0000-4000-8000-000000000001";
  const noPlanId = "a0000000-0000-4000-8000-000000000002";
  const internalKey = "fixture-internal-key-not-used-in-production-123";
  const plan: Record<string, any> = {
    id: ownerId, email: "owner@example.test", name: "Synthetic Workspace", claimed_at: "2026-01-01",
    plan_status: "active", creem_customer_id: "cust_fixtureOwner", creem_subscription_id: "sub_fixtureOwner",
  };
  const noPlan = { id: noPlanId, email: "other@example.test", name: "No Plan Workspace", claimed_at: "2026-01-01" };
  Object.assign(process.env, { SUPABASE_URL: origin, SUPABASE_SECRET_KEY: "local-fixture",
    CREEM_API_KEY: key, CREEM_PRODUCT_ID: product, CREEM_WEBHOOK_SECRET: secret, APP_URL: origin, PAYWALL: "",
    INTERNAL_API_KEY: internalKey });
  const calls: string[] = [];
  let portalReturns = "https://creem.io/portal/cust_fixtureOwner?token=fixture";
  const writes: Record<string, unknown>[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input, init) => {
    const url = new URL(String(input));
    if (url.host === "test-api.creem.io") {
      calls.push(url.pathname);
      assert.equal(new Headers(init?.headers).get("x-api-key"),key);
      if (url.pathname === "/v1/products") return Response.json({ price:4900,currency:"EUR",billing_period:"every-month" });
      assert.equal(url.pathname,"/v1/customers/billing","No Creem cancel, checkout or other write was requested");
      assert.equal(init?.method,"POST");
      assert.equal(init?.redirect,"error");
      assert.deepEqual(JSON.parse(String(init?.body)),{customer_id:"cust_fixtureOwner"});
      return Response.json({customer_portal_link:portalReturns});
    }
    if (url.origin !== origin) {
      assert.equal(url.hostname,"127.0.0.1");
      return realFetch(input,init);
    }
    if (url.pathname === "/auth/v1/user") {
      const token = new Headers(init?.headers).get("authorization");
      if (token === "Bearer fake.owner.token") return Response.json({email:plan.email});
      if (token === "Bearer fake.other.token") return Response.json({email:noPlan.email});
      return new Response(null,{status:401});
    }
    if (url.pathname === "/rest/v1/api_keys") return Response.json([{org:plan}]);
    if (url.pathname === "/rest/v1/orgs") {
      const email = url.searchParams.get("email");
      const subscription = url.searchParams.get("creem_subscription_id");
      if (init?.method !== "PATCH") return Response.json(
        email === `eq.${noPlan.email}` ? [noPlan] : subscription && subscription !== `eq.${plan.creem_subscription_id}` ? [] : [plan],
      );
      assert.equal(url.searchParams.get("id"),`eq.${plan.id}`);
      if (subscription && subscription !== `eq.${plan.creem_subscription_id}`) return Response.json([]);
      const update = JSON.parse(String(init.body));
      if (plan.plan_updated_at && Date.parse(update.plan_updated_at) <= Date.parse(plan.plan_updated_at)) return Response.json([]);
      writes.push(update);
      Object.assign(plan,update);
      return Response.json([plan]);
    }
    if (url.pathname === "/rest/v1/documents") return Response.json([]);
    if (url.pathname === "/rest/v1/tenders") return Response.json([{id:"a-test-tender"}]);
    if (url.pathname.startsWith("/storage/")) return new Response(null,{status:404});
    throw new Error(`Unexpected fixture request: ${url.pathname}`);
  }) as typeof fetch;
  const { handler } = await import("./server.ts");
  const server = createServer(handler).listen(0,"127.0.0.1");
  await once(server,"listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (path: string, method = "GET", token = "fake.owner.token", options: RequestInit = {}) =>
    realFetch(base+path,{method, ...options, headers:{authorization:`Bearer ${token}`, ...options.headers}});
  const report = async () => (await (await call("/v1/onboarding")).json()).billing;
  const now = Date.now(), periodEnd = new Date(now+3600_000).toISOString();
  const created = (n: number) => new Date(now+n).toISOString();
  function webhook(eventType: string, status: string, seq: number, when?: string, signatureValid = true, subId = "sub_fixtureOwner", eventProduct = product) {
    const raw = JSON.stringify({eventType,created_at:now+seq,object:{id:subId,status,product:{id:eventProduct},
      customer:{id:"cust_fixtureOwner"},updated_at:created(seq),current_period_end_date:when}});
    return realFetch(base+"/webhooks/creem",{method:"POST",body:raw,headers:{"creem-signature":
      signatureValid ? createHmac("sha256",secret).update(raw).digest("hex") : "0".repeat(64)}});
  }
  try {
    assert.equal((await call("/v1/billing/portal","POST","bad")).status,401);
    assert.equal((await call("/v1/billing/portal","POST","tnd_"+"x".repeat(43))).status,403);
    assert.equal((await call("/v1/billing/portal","POST",internalKey,{headers:{"x-org-id":ownerId}})).status,403);
    assert.equal((await call("/v1/billing/portal","POST","fake.other.token")).status,404);
    assert.equal(calls.length,0);
    const opened = await call("/v1/billing/portal","POST","fake.owner.token",{
      body:JSON.stringify({customer_id:"cust_wrongOwner"}),headers:{"content-type":"application/json"}});
    assert.equal(opened.status,200);
    assert.equal(opened.headers.get("cache-control"),"no-store");
    assert.deepEqual(await opened.json(),{portal_url:portalReturns});
    assert.equal(writes.length,0);
    portalReturns="https://creem.io.evil.test/steal";
    assert.equal((await call("/v1/billing/portal","POST")).status,502);
    const pre = await report();
    assert.equal(pre.status,"active"); assert.equal(pre.accessEndsAt,null); assert.equal(pre.mode,"test");
    assert.equal((await webhook("subscription.scheduled_cancel","scheduled_cancel",1,periodEnd,false)).status,401);
    assert.equal((await webhook("subscription.scheduled_cancel","scheduled_cancel",1,periodEnd,true,"sub_other","prod_other")).status,200);
    assert.equal(writes.length,0);
    assert.equal((await webhook("subscription.scheduled_cancel","active",2,periodEnd)).status,200);
    const scheduled = await report();
    assert.equal(scheduled.status,"scheduled_cancel"); assert.equal(scheduled.accessEndsAt,periodEnd);
    assert.equal(scheduled.paid,true); assert.equal(scheduled.paywall,false);
    assert.equal((await call("/v1/billing/checkout","POST")).status,409);
    assert.equal((await webhook("subscription.canceled","canceled",3)).status,200);
    assert.equal((await report()).paid,true,"missing terminal date must not erase the verified paid period");
    assert.equal((await webhook("subscription.active","active",1)).status,200);
    assert.equal((await report()).status,"scheduled_cancel","stale activation must not undo cancellation");
    assert.equal((await webhook("subscription.canceled","canceled",4,new Date(now-1).toISOString())).status,200);
    const ended = await report();
    assert.equal(ended.status,"canceled"); assert.equal(ended.paid,false); assert.equal(ended.paywall,true);
    assert.deepEqual(calls,["/v1/customers/billing","/v1/customers/billing","/v1/products"]);
  } finally { globalThis.fetch = realFetch; server.close(); }
});
