import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { IncomingMessage, ServerResponse } from "node:http"
import type { Connect, Plugin } from "vite"

const CHECKOUT_API = "https://test-api.creem.io/v1/checkouts"
const COOKIE = "tendora_billing"
const SUBSCRIPTION_EVENTS = new Set([
  "subscription.active", "subscription.paid", "subscription.trialing", "subscription.paused",
  "subscription.canceled", "subscription.scheduled_cancel", "subscription.past_due",
  "subscription.unpaid", "subscription.expired", "subscription.update",
])
const SUBSCRIPTION_STATUSES = new Set([
  "active", "trialing", "paused", "canceled", "scheduled_cancel", "past_due", "unpaid", "expired",
])

type JsonObject = Record<string, unknown>
type Subscription = { id: string; status: string; updatedAt: number; eventAt: number }
type Attempt = {
  requestId: string
  checkout?: Promise<string>
  subscription?: Subscription
}

function object(value: unknown): JsonObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : undefined
}

function json(response: ServerResponse, code: number, body: unknown) {
  response.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" })
  response.end(JSON.stringify(body))
}

function appUrl(value: string) {
  try {
    const url = new URL(value)
    if (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost")) {
      return url
    }
  } catch {
    // Leave billing disabled until the app origin is configured.
  }
}

export function createCreemMiddleware(env: Record<string, string | undefined>, fetchCheckout = fetch): Connect.NextHandleFunction {
  const apiKey = env.CREEM_API_KEY ?? ""
  const productId = env.CREEM_PRODUCT_ID ?? ""
  const secret = env.CREEM_WEBHOOK_SECRET
  const origin = appUrl(env.CREEM_APP_URL ?? "")?.origin
  const enabled = apiKey.startsWith("creem_test_") && productId.startsWith("prod_") && Boolean(secret && origin)
  const sessions = new Map<string, Attempt>()
  const requests = new Map<string, Attempt>()
  const subscriptions = new Map<string, Attempt>()

  async function createCheckout(requestId: string) {
    const response = await fetchCheckout(CHECKOUT_API, {
      method: "POST",
      headers: { "x-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        product_id: productId,
        request_id: requestId,
        metadata: { tendora_request_id: requestId },
        success_url: new URL("/settings?checkout=returned", origin).href,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) throw new Error("CREEM checkout request failed")
    const checkout = object(await response.json())
    if (checkout?.mode !== "test" || typeof checkout.checkout_url !== "string") {
      throw new Error("CREEM did not return a test checkout")
    }
    const url = new URL(checkout.checkout_url)
    const hostedCheckout = ["https://checkout.creem.io", "https://checkout-test.creem.io"].includes(url.origin)
    const testCheckout = url.origin === "https://creem.io" && url.pathname.startsWith("/test/checkout/")
    if (!(hostedCheckout || testCheckout) || url.username || url.password) {
      throw new Error("CREEM returned an unexpected checkout URL")
    }
    return url.href
  }

  function updateSubscription(event: JsonObject) {
    const type = event.eventType
    const eventAt = event.created_at
    const payload = object(event.object)
    if (!payload || typeof type !== "string" || typeof eventAt !== "number" || !Number.isFinite(eventAt)) return
    const completed = type === "checkout.completed"
    if (!completed && !SUBSCRIPTION_EVENTS.has(type)) return
    const subscription = completed ? object(payload.subscription) : payload
    if (!subscription || [payload.mode, subscription.mode].some((mode) => mode !== undefined && mode !== "test")) return
    const { id, status } = subscription
    const product = completed ? payload.product : subscription.product
    if (typeof id !== "string" || !id.startsWith("sub_") || (object(product)?.id ?? product) !== productId) return
    if (typeof status !== "string" || !SUBSCRIPTION_STATUSES.has(status)) return

    const known = subscriptions.get(id)
    const requestId = completed ? payload.request_id : object(subscription.metadata)?.tendora_request_id
    const attempt = known ?? (typeof requestId === "string" ? requests.get(requestId) : undefined)
    if (!attempt || (attempt.subscription && attempt.subscription.id !== id)) return
    const previous = attempt.subscription
    const objectTime = typeof subscription.updated_at === "string" ? Date.parse(subscription.updated_at) : NaN
    const updatedAt = Number.isFinite(objectTime) ? objectTime : eventAt
    if (previous && (updatedAt < previous.updatedAt ||
      (updatedAt === previous.updatedAt && (completed || eventAt <= previous.eventAt)))) return

    attempt.subscription = { id, status, updatedAt, eventAt }
    subscriptions.set(id, attempt)
  }

  async function handleWebhook(req: IncomingMessage, res: ServerResponse) {
    if (!enabled || !secret) return json(res, 503, { error: "Test billing is unavailable." })
    const signature = req.headers["creem-signature"]
    if (typeof signature !== "string" || !/^[a-f\d]{64}$/i.test(signature)) {
      return json(res, 401, { error: "Invalid webhook signature." })
    }

    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
      size += chunk.length
      if (size > 256 * 1024) {
        req.resume()
        return json(res, 413, { error: "Webhook body is too large." })
      }
      chunks.push(chunk)
    }
    const raw = Buffer.concat(chunks)
    const expected = createHmac("sha256", secret).update(raw).digest()
    if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) {
      return json(res, 401, { error: "Invalid webhook signature." })
    }

    let event: JsonObject | undefined
    try {
      event = object(JSON.parse(raw.toString("utf8")))
    } catch {
      return json(res, 400, { error: "Invalid webhook JSON." })
    }
    if (!event) return json(res, 400, { error: "Invalid webhook event." })
    updateSubscription(event)
    json(res, 200, { received: true })
  }

  return (req, res, next) => {
    const pathname = req.url?.split("?", 1)[0]
    if (pathname !== "/api/billing/status" && pathname !== "/api/billing/checkout" && pathname !== "/webhooks/creem") {
      return next()
    }
    void handle().catch(() => json(res, 500, { error: "Test billing request failed. Try again." }))

    async function handle() {
      const method = pathname === "/api/billing/status" ? "GET" : "POST"
      if (req.method !== method) {
        res.setHeader("Allow", method)
        return json(res, 405, { error: "Method not allowed." })
      }
      if (pathname === "/webhooks/creem") return handleWebhook(req, res)

      const sessionId = req.headers.cookie?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([a-f0-9-]{36})(?:;|$)`))?.[1]
      const attempt = sessionId ? sessions.get(sessionId) : undefined
      if (method === "GET") {
        if (enabled && !sessionId) {
          const secure = origin?.startsWith("https:") ? "; Secure" : ""
          res.setHeader("Set-Cookie", `${COOKIE}=${randomUUID()}; Path=/api/billing; HttpOnly; SameSite=Lax${secure}`)
        }
        return json(res, 200, { enabled, status: attempt?.subscription?.status ?? (attempt?.checkout ? "pending" : "none") })
      }
      if (!enabled) return json(res, 503, { error: "Test billing is unavailable." })
      if (req.headers.origin !== origin || !sessionId) return json(res, 403, { error: "Reopen Settings and try again." })
      if (attempt?.subscription) return json(res, 409, { error: "This browser already has a test subscription." })

      const current = attempt ?? { requestId: randomUUID() }
      sessions.set(sessionId, current)
      requests.set(current.requestId, current)
      try {
        current.checkout ??= createCheckout(current.requestId)
        const checkoutUrl = await current.checkout
        json(res, 200, { checkoutUrl })
      } catch {
        current.checkout = undefined
        json(res, 502, { error: "CREEM checkout could not be opened. Try again." })
      }
    }
  }
}

export function creemBilling(env: Record<string, string>): Plugin {
  return {
    name: "tendora-creem-billing",
    configureServer(server) {
      server.middlewares.use(createCreemMiddleware(env))
    },
    configurePreviewServer(server) {
      server.middlewares.use(createCreemMiddleware(env))
    },
  }
}
