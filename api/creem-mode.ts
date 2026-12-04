type Settings = NodeJS.ProcessEnv
export type CreemMode = "test" | "live"
export type CreemProvider = {mode:CreemMode; key:string; product:string; secret:string; origin:string; app:string}
const TEST = "https://test-api.creem.io/v1"
const LIVE = "https://api.creem.io/v1"
const PRODUCT = /^prod_[a-z\d_]+$/i
export const liveWebhookPath = "/webhooks/creem/live"
export const testWebhookPath = "/webhooks/creem"

export function configuredMode(env:Settings = process.env):CreemMode|undefined {
  const mode=env.CREEM_BILLING_MODE
  return mode == null || mode === "" || mode === "test" ? "test" : mode === "live" ? "live" : undefined
}

export function creemProvider(mode:CreemMode,env:Settings=process.env):CreemProvider|undefined {
  const key=mode==="test"?env.CREEM_API_KEY:env.CREEM_LIVE_API_KEY
  const product=mode==="test"?env.CREEM_PRODUCT_ID:env.CREEM_LIVE_PRODUCT_ID
  const secret=mode==="test"?env.CREEM_WEBHOOK_SECRET:env.CREEM_LIVE_WEBHOOK_SECRET
  const app=env.APP_URL
  if (!key || !product || !PRODUCT.test(product) || !secret || !app) return
  const sandboxKey=/^creem_test_[a-z\d_-]+$/i.test(key)
  if (mode==="test" ? !sandboxKey : sandboxKey || !/^creem_[a-z\d_-]+$/i.test(key)) return
  try {
    const url=new URL(app)
    if (!["http:","https:"].includes(url.protocol) || url.username || url.password) return
    if (mode==="live" && (url.protocol!=="https:" || secret===env.CREEM_WEBHOOK_SECRET || product===env.CREEM_PRODUCT_ID ||
      key===env.CREEM_API_KEY || secret.length<16 || env.CREEM_LIVE_WEBHOOK_URL!==new URL(liveWebhookPath,url).href)) return
    return {mode,key,product,secret,app:url.href,origin:mode==="test"?TEST:LIVE}
  } catch { return }
}

export function providerRequest(provider:CreemProvider,path:string,init:RequestInit={},send:typeof fetch=fetch) {
  // Callers construct fixed provider paths from identifiers. Never forward secrets on redirects.
  if (!path.startsWith("/") || path.startsWith("//")) throw Error("Invalid Creem provider path")
  return send(provider.origin+path,{...init,redirect:"error",headers:{"x-api-key":provider.key,"content-type":"application/json"},signal:AbortSignal.timeout(10_000)})
}

export function approvedLiveTerms(env:Settings=process.env) {
  const amount=env.CREEM_LIVE_APPROVED_PRICE_MINOR ?? "", currency=env.CREEM_LIVE_APPROVED_CURRENCY ?? "", period=env.CREEM_LIVE_APPROVED_PERIOD ?? ""
  const tax_mode=env.CREEM_LIVE_APPROVED_TAX_MODE
  if ((tax_mode!=="inclusive" && tax_mode!=="exclusive") || !/^[1-9]\d{0,7}$/.test(amount)||!/^[A-Z]{3}$/.test(currency)||!/^every-(month|three-months|six-months|year)$/.test(period)||
    env.CREEM_LIVE_METERING!=="off") return
  return {price:Number(amount),currency,billing_period:period,tax_mode}
}

/** Read-only live product identity/terms check. No subscription or checkout writes. */
export async function verifyLiveTerms(provider:CreemProvider,env:Settings=process.env,send:typeof fetch=fetch) {
  const expected=approvedLiveTerms(env)
  if (provider.mode!=="live" || !expected) throw Error("Approved fixed-price live terms are incomplete")
  const r=await providerRequest(provider,`/products?product_id=${encodeURIComponent(provider.product)}`,{method:"GET"},send)
  if (!r.ok) throw Error(`Live product verification failed (HTTP ${r.status})`)
  const body=await r.json()
  if (body.id!==provider.product || body.billing_type!=="recurring" ||
      body.price!==expected.price || body.currency!==expected.currency || body.billing_period!==expected.billing_period || body.tax_mode!==expected.tax_mode ||
      (body.status!==undefined && body.status!=="active") ||
      body.metered===true || (Array.isArray(body.meters)&&body.meters.length) || (Array.isArray(body.addons)&&body.addons.length))
    throw Error("Live product does not match approved recurring terms")
  return expected
}

export function checkoutOpen(mode:CreemMode|undefined,env:Settings=process.env) {
  return mode==="test"? (env.CREEM_TEST_CHECKOUT == null || ["","on"].includes(env.CREEM_TEST_CHECKOUT)) :
    mode==="live" && env.CREEM_LIVE_CHECKOUT==="on" && !!approvedLiveTerms(env)
}

/** Sandbox/unclassified legacy columns are never a source of live entitlements. */
export function planStatus(org:Record<string,unknown>,mode:CreemMode|undefined=configuredMode()):string {
  const status=mode==="test"?org.plan_status:mode==="live"?org.creem_live_status:undefined
  // A live status without a verified live mapping can never grant access.
  if (mode==="live" && (typeof org.creem_live_subscription_id!=="string" || !/^sub_[a-z\d]+$/i.test(org.creem_live_subscription_id) ||
    !org.creem_live_updated_at)) return "none"
  return typeof status==="string"?status:"none"
}

export function planColumns(mode=configuredMode()):string {
  return mode==="live"?"creem_live_status,creem_live_period_end,creem_live_subscription_id,creem_live_updated_at":"plan_status,plan_period_end"
}

export function modePlan(org:Record<string,unknown>,mode=configuredMode()) {
  return {plan_status:planStatus(org,mode),
    plan_period_end:mode==="live"?org.creem_live_period_end:org.plan_period_end}
}

export function modeCustomer(org:Record<string,unknown>,mode=configuredMode()) {
  return mode==="test"?org.creem_customer_id:mode==="live"&&planStatus(org,mode)!=="none"?org.creem_live_customer_id:undefined
}
