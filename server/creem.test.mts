import assert from "node:assert/strict"
import { createHmac } from "node:crypto"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { test } from "node:test"
import { createCreemMiddleware } from "./creem.mts"

const env = {
  CREEM_API_KEY: "creem_test_fixture",
  CREEM_PRODUCT_ID: "prod_fixture",
  CREEM_WEBHOOK_SECRET: "fixture-signing-secret",
  CREEM_APP_URL: "http://localhost:5173",
}
const checkoutUrl = "https://creem.io/test/checkout/prod_fixture/ch_fixture"
const initialTime = 1728734327412

async function startServer(t: { after: (cleanup: () => void) => void }, fetchCheckout: typeof fetch, config = env) {
  const billing = createCreemMiddleware(config, fetchCheckout)
  const server = createServer((req, res) => billing(req, res, () => { res.writeHead(404).end() }))
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  t.after(() => server.close())
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

test("isolates checkout attempts and applies only verified, matching subscription events", async (t) => {
  const requestIds: string[] = []
  const base = await startServer(t, async (url, init) => {
    assert.equal(url, "https://test-api.creem.io/v1/checkouts")
    assert.equal(new Headers(init?.headers).get("x-api-key"), env.CREEM_API_KEY)
    const request = JSON.parse(String(init?.body))
    assert.equal(request.product_id, env.CREEM_PRODUCT_ID)
    assert.equal(request.success_url, `${env.CREEM_APP_URL}/?checkout=returned`)
    assert.equal(request.metadata.tendora_request_id, request.request_id)
    requestIds.push(request.request_id)
    return Response.json({ mode: "test", checkout_url: checkoutUrl })
  })

  const status = (cookie = "") => fetch(`${base}/api/billing/status`, { headers: { cookie } })
  const start = (cookie: string, origin = env.CREEM_APP_URL) => fetch(`${base}/api/billing/checkout`, { method: "POST", headers: { cookie, origin } })
  const initial = await status()
  assert.deepEqual(await initial.json(), { enabled: true, status: "none" })
  const setCookie = initial.headers.get("set-cookie")!
  assert.match(setCookie, /HttpOnly; SameSite=Lax/)
  const cookie = setCookie.split(";", 1)[0]
  assert.equal((await start(cookie, "https://other.example")).status, 403)
  assert.equal((await start("tendora_billing=00000000-0000-0000-0000-000000000000")).status, 403)
  const checkouts = await Promise.all([start(cookie), start(cookie)])
  for (const checkout of checkouts) assert.deepEqual(await checkout.json(), { checkoutUrl })
  assert.equal(requestIds.length, 1)
  assert.equal((await (await status(cookie)).json()).status, "pending")

  const subscription = {
    id: "sub_fixture", status: "active", mode: "test", product: { id: env.CREEM_PRODUCT_ID },
    updated_at: new Date(initialTime).toISOString(),
  }
  const completed = {
    id: "evt_checkout", eventType: "checkout.completed", created_at: initialTime,
    object: { id: "ch_fixture", mode: "test", request_id: requestIds[0], product: subscription.product, subscription },
  }
  const send = (event: unknown, tamper = false) => {
    const body = JSON.stringify(event, null, 2)
    const signature = createHmac("sha256", env.CREEM_WEBHOOK_SECRET).update(body).digest("hex")
    return fetch(`${base}/webhooks/creem`, {
      method: "POST", headers: { "creem-signature": signature }, body: tamper ? body + " " : body,
    })
  }
  assert.equal((await send(completed, true)).status, 401)
  assert.equal((await send({ ...completed, object: { ...completed.object, product: "prod_other" } })).status, 200)
  assert.equal((await send({ ...completed, object: { ...completed.object, request_id: "unknown" } })).status, 200)
  assert.equal((await (await status(cookie)).json()).status, "pending")
  assert.equal((await send(completed)).status, 200)
  assert.equal((await (await status(cookie)).json()).status, "active")
  assert.equal((await (await status()).json()).status, "none")
  assert.equal((await start(cookie)).status, 409)

  const canceled = {
    id: "evt_canceled", eventType: "subscription.canceled", created_at: initialTime + 1000,
    object: { ...subscription, status: "canceled", updated_at: new Date(initialTime + 1000).toISOString() },
  }
  assert.equal((await send(canceled)).status, 200)
  assert.equal((await send(canceled)).status, 200)
  assert.equal((await send({ ...completed, created_at: initialTime + 2000 })).status, 200)
  assert.equal((await (await status(cookie)).json()).status, "canceled")
})

test("rejects a live key and reuses the request ID after a provider failure", async (t) => {
  const requestIds: string[] = []
  const provider: typeof fetch = async (_, init) => {
    requestIds.push(JSON.parse(String(init?.body)).request_id)
    return requestIds.length === 1 ? new Response(null, { status: 503 }) : Response.json({ mode: "test", checkout_url: checkoutUrl })
  }
  const disabled = await startServer(t, provider, { ...env, CREEM_API_KEY: "creem_live_fixture" })
  const status = await fetch(`${disabled}/api/billing/status`)
  assert.deepEqual(await status.json(), { enabled: false, status: "none" })
  assert.equal((await fetch(`${disabled}/api/billing/checkout`, { method: "POST" })).status, 503)
  assert.equal(requestIds.length, 0)

  const base = await startServer(t, provider)
  const cookie = (await fetch(`${base}/api/billing/status`)).headers.get("set-cookie")!.split(";", 1)[0]
  const start = () => fetch(`${base}/api/billing/checkout`, { method: "POST", headers: { cookie, origin: env.CREEM_APP_URL } })
  assert.equal((await start()).status, 502)
  assert.equal((await start()).status, 200)
  assert.equal(requestIds.length, 2)
  assert.equal(requestIds[0], requestIds[1])
})
