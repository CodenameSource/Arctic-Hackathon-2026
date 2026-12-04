import { creemProvider,verifyLiveTerms } from "./creem-mode.ts"
try {
  const live=creemProvider("live")
  if (!live) throw Error("Live key, approved product, distinct signing secret or exact HTTPS webhook URL missing/mixed")
  const terms=await verifyLiveTerms(live)
  console.log(`Read-only live product match: ${terms.currency} ${terms.price} minor units / ${terms.billing_period}. No checkout or webhook changed.`)
} catch (error) {
  const message=error instanceof Error?error.message:"Verification failed"
  console.error("Creem live is NOT ready:",/^(Live |Approved )/.test(message)?message:"Live product verification failed.")
  process.exitCode=1
}
