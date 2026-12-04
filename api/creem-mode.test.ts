import test from "node:test"
import assert from "node:assert/strict"
import { createServer } from "node:http"
import { createHmac } from "node:crypto"
import { once } from "node:events"
import { creemProvider, configuredMode, checkoutOpen, verifyLiveTerms, modeCustomer, modePlan } from "./creem-mode.ts"

const liveSecret="fixture-live-secret-distinct"
const testSecret="fixture-test-secret-distinct"
const terms={id:"prod_liveFixture",price:9900,currency:"EUR",billing_type:"recurring",billing_period:"every-month",tax_mode:"inclusive"}
const cfg={
  CREEM_API_KEY:"creem_test_fixture",CREEM_PRODUCT_ID:"prod_testFixture",CREEM_WEBHOOK_SECRET:testSecret,
  CREEM_LIVE_API_KEY:"creem_live_fixture",CREEM_LIVE_PRODUCT_ID:terms.id,CREEM_LIVE_WEBHOOK_SECRET:liveSecret,
  APP_URL:"https://fixture.invalid",CREEM_LIVE_WEBHOOK_URL:"https://fixture.invalid/webhooks/creem/live",
  CREEM_LIVE_APPROVED_PRICE_MINOR:"9900",CREEM_LIVE_APPROVED_CURRENCY:"EUR",
  CREEM_LIVE_APPROVED_PERIOD:"every-month",CREEM_LIVE_APPROVED_TAX_MODE:"inclusive",CREEM_LIVE_METERING:"off",
}
test("explicit mode, legacy sandbox default, mixed and incomplete credentials fail closed",()=>{
  assert.equal(configuredMode(cfg),"test")
  assert.equal(configuredMode({...cfg,CREEM_BILLING_MODE:"production"}),undefined)
  assert.equal(creemProvider("test",cfg)?.origin,"https://test-api.creem.io/v1")
  assert.equal(creemProvider("live",cfg)?.origin,"https://api.creem.io/v1")
  for(const delta of [
    {CREEM_LIVE_API_KEY:cfg.CREEM_API_KEY},{CREEM_LIVE_PRODUCT_ID:cfg.CREEM_PRODUCT_ID},
    {CREEM_LIVE_WEBHOOK_SECRET:testSecret},{CREEM_LIVE_WEBHOOK_URL:"https://fixture.invalid/webhooks/creem"},
    {CREEM_LIVE_WEBHOOK_URL:"https://evil.invalid/webhooks/creem/live"},{APP_URL:"http://fixture.invalid"},
    {CREEM_LIVE_PRODUCT_ID:""},{CREEM_LIVE_WEBHOOK_SECRET:""},
  ]) assert.equal(creemProvider("live",{...cfg,...delta}),undefined)
  assert.equal(creemProvider("test",{...cfg,CREEM_API_KEY:cfg.CREEM_LIVE_API_KEY}),undefined)
  assert.equal(checkoutOpen("test",cfg),true)
  assert.equal(checkoutOpen("live",cfg),false)
  assert.equal(checkoutOpen("live",{...cfg,CREEM_LIVE_CHECKOUT:"on",CREEM_LIVE_METERING:"on"}),false)
  assert.equal(checkoutOpen("live",{...cfg,CREEM_LIVE_CHECKOUT:"on",CREEM_LIVE_APPROVED_TAX_MODE:undefined}),false)
  assert.equal(checkoutOpen("live",{...cfg,CREEM_LIVE_CHECKOUT:"on"}),true)
})
test("live price preflight is only a same-mode GET and rejects pricing, cadence, product or metering drift",async()=>{
  const provider=creemProvider("live",cfg)!
  const stub=(body:unknown)=>(async(input,init)=>{
    assert.equal(String(input),"https://api.creem.io/v1/products?product_id=prod_liveFixture")
    assert.equal(init?.method,"GET")
    assert.equal(init?.redirect,"error")
    assert.equal(new Headers(init?.headers).get("x-api-key"),cfg.CREEM_LIVE_API_KEY)
    return Response.json(body)
  }) as typeof fetch
  assert.deepEqual(await verifyLiveTerms(provider,cfg,stub(terms)),{price:9900,currency:"EUR",billing_period:"every-month",tax_mode:"inclusive"})
  for(const change of [{price:10000},{currency:"USD"},{id:"prod_other"},{billing_period:"every-year"},{billing_type:"onetime"},{meters:[{}]},{metered:true},{tax_mode:"exclusive"},{tax_mode:undefined}])
    await assert.rejects(verifyLiveTerms(provider,cfg,stub({...terms,...change})),/does not match/)
})
test("sandbox status or identifiers never substitute for a live mapping",()=>{
  const facts={plan_status:"active",creem_customer_id:"cust_testOwner",creem_subscription_id:"sub_testOwner"}
  assert.equal(modePlan(facts,"test").plan_status,"active")
  assert.equal(modePlan({...facts,creem_live_status:"active"},"live").plan_status,"none")
  assert.equal(modeCustomer(facts,"live"),undefined)
})
test("signed verified production events remain active while checkout is closed; test and live routes/IDs stay separate",async()=>{
  Object.assign(process.env,cfg,{SUPABASE_URL:"https://db.invalid",SUPABASE_SECRET_KEY:"fixture",
    CREEM_BILLING_MODE:"test",CREEM_LIVE_CHECKOUT:"off",KEENABLE_MONITORS:"off"})
  const id="a0000000-0000-4000-8000-000000000001"
  const org:Record<string,any>={id,email:"buyer@example.test",name:"Synthetic",claimed_at:"2026-01-01",
    plan_status:"active",creem_customer_id:"cust_testOwner",creem_subscription_id:"sub_testOwner",
    creem_live_subscription_id:null,creem_live_updated_at:null}
  const writes:Record<string,unknown>[]=[]
  const calls:{host:string;method:string;path:string}[]=[]
  let fakeProduct=terms, sequence=0, providerStatus="active", missingMigration=false
  const actual=fetch
  globalThis.fetch=(async(input,init)=>{
    const u=new URL(String(input)), method=init?.method??"GET"
    if (u.hostname.endsWith(".creem.io")) {
      calls.push({host:u.hostname,method,path:u.pathname})
      const live=u.hostname==="api.creem.io"
      assert.equal(new Headers(init?.headers).get("x-api-key"),live?cfg.CREEM_LIVE_API_KEY:cfg.CREEM_API_KEY)
      if(u.pathname==="/v1/products") return Response.json(live?fakeProduct:{...terms,id:cfg.CREEM_PRODUCT_ID})
      if(u.pathname==="/v1/checkouts") {
        assert.equal(method,"POST")
        const b=JSON.parse(String(init?.body))
        assert.deepEqual(b.customer,{email:org.email})
        assert.equal(b.product_id,live?cfg.CREEM_LIVE_PRODUCT_ID:cfg.CREEM_PRODUCT_ID)
        assert.equal(b.metadata.billing_mode,live?"live":undefined)
        return Response.json({checkout_url:"https://creem.io/fixture"})
      }
      if(u.pathname==="/v1/subscriptions") {
        assert.ok(live);assert.equal(method,"GET")
        if(u.searchParams.get("subscription_id")!=="sub_liveOwner")return new Response("",{status:404})
        return Response.json({id:"sub_liveOwner",status:providerStatus,product:{id:terms.id},customer:{id:"cust_liveOwner"},
          updated_at:new Date(1_800_000_000_000+sequence*1000).toISOString()})
      }
      assert.equal(u.pathname,"/v1/customers/billing")
      assert.equal(JSON.parse(String(init?.body)).customer_id,live?"cust_liveOwner":"cust_testOwner")
      return Response.json({customer_portal_link:"https://creem.io/fixture-portal"})
    }
    if(u.hostname==="db.invalid"){
      if(u.pathname==="/auth/v1/user")return Response.json({email:org.email})
      if(u.pathname==="/rest/v1/orgs"){
        if(method==="PATCH"){
          const write=JSON.parse(String(init?.body))
          assert.equal(u.searchParams.get("id"),`eq.${id}`)
          assert.ok(!Object.hasOwn(write,"plan_status"),"live event cannot rewrite legacy plan")
          writes.push(write);Object.assign(org,write)
          return Response.json([org])
        }
        const sub=u.searchParams.get("creem_live_subscription_id")
        if(sub) return Response.json(sub===`eq.${org.creem_live_subscription_id}`?[org]:[])
        if(missingMigration) {const{creem_live_subscription_id,creem_live_updated_at,...legacy}=org;return Response.json([legacy])}
        return Response.json([org])
      }
      if(u.pathname==="/rest/v1/tenders") return Response.json([{id:"found-fixture"}])
      if(u.pathname.startsWith("/rest/v1/"))return Response.json([])
      return new Response("",{status:404})
    }
    assert.equal(u.hostname,"127.0.0.1")
    return actual(input,init)
  }) as typeof fetch
  const {handler}=await import("./server.ts")
  const server=createServer(handler).listen(0,"127.0.0.1");await once(server,"listening")
  const origin=`http://127.0.0.1:${(server.address() as {port:number}).port}`
  const request=(path:string,method="GET")=>actual(origin+path,{method,headers:{authorization:"Bearer fixture.owner.jwt"}})
  const report=async()=>(await (await request("/v1/onboarding")).json()).billing
  const event=(path:string,secret:string,objectMode:string,eventType="checkout.completed",subId="sub_liveOwner")=>{
    const sub={id:subId,status:"active",product:{id:terms.id},customer:{id:"cust_liveOwner"},mode:objectMode}
    const object=eventType==="checkout.completed"?{mode:objectMode,subscription:sub,product:{id:terms.id},request_id:id,metadata:{org_id:id,billing_mode:"live"}}:sub
    const raw=JSON.stringify({eventType,object})
    return actual(origin+path,{method:"POST",body:raw,headers:{"creem-signature":createHmac("sha256",secret).update(raw).digest("hex")}})
  }
  try{
    assert.equal((await report()).paid,true)
    assert.equal((await request("/v1/billing/portal","POST")).status,200)
    org.plan_status="canceled"
    assert.equal((await request("/v1/billing/checkout","POST")).status,201)
    org.plan_status="active"
    process.env.CREEM_BILLING_MODE="live"
    assert.equal((await report()).paid,false)
    assert.equal((await request("/v1/billing/portal","POST")).status,404)
    assert.equal((await request("/v1/billing/checkout","POST")).status,503)
    assert.equal((await event("/webhooks/creem/live",testSecret,"test")).status,401)
    assert.equal((await event("/webhooks/creem/live",liveSecret,"test")).status,200)
    assert.equal((await event("/webhooks/creem/live",liveSecret,"prod","checkout.completed","sub_testOwner")).status,502)
    assert.equal(writes.length,0)
    process.env.CREEM_LIVE_CHECKOUT="on"
    missingMigration=true
    assert.equal((await request("/v1/billing/checkout","POST")).status,503)
    missingMigration=false
    fakeProduct={...terms,price:10000}
    assert.equal((await request("/v1/billing/checkout","POST")).status,503)
    assert.equal(calls.filter(c=>c.host==="api.creem.io"&&c.path==="/v1/checkouts").length,0)
    fakeProduct=terms
    assert.equal((await request("/v1/billing/checkout","POST")).status,201)
    process.env.CREEM_LIVE_CHECKOUT="off"
    assert.equal((await event("/webhooks/creem/live",liveSecret,"prod")).status,200)
    assert.equal((await report()).paid,true)
    assert.equal(org.plan_status,"active")
    assert.equal(org.creem_customer_id,"cust_testOwner")
    assert.equal(org.creem_live_customer_id,"cust_liveOwner")
    assert.equal((await request("/v1/billing/portal","POST")).status,200)
    sequence++;providerStatus="past_due"
    assert.equal((await event("/webhooks/creem/live",liveSecret,"prod","subscription.past_due")).status,200)
    assert.equal((await report()).paid,false)
    assert.equal((await request("/v1/billing/checkout","POST")).status,503)
    assert.equal(writes.length,2)
  }finally{server.close();globalThis.fetch=actual}
})
