type Plan = { plan_status?: string | null; plan_period_end?: unknown };

export function creemPeriodEnd(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function subscriptionAccess(plan: Plan, now = Date.now()) {
  const status = plan.plan_status ?? "none";
  if (status === "active" || status === "trialing") return { status, paid: true, accessEndsAt: null };
  if (status !== "scheduled_cancel" && status !== "canceled") return { status, paid: false, accessEndsAt: null };
  const accessEndsAt = creemPeriodEnd(plan.plan_period_end);
  // A legacy scheduled cancellation without a synced date remains entitled until Creem sends its terminal event.
  const paid = accessEndsAt ? Date.parse(accessEndsAt) > now : status === "scheduled_cancel";
  return { status: paid ? "scheduled_cancel" : "canceled", paid, accessEndsAt };
}

export function creemPortalUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = URL.parse(value);
  return url && url.protocol === "https:" && !url.username && !url.password && !url.port &&
    (url.hostname === "creem.io" || url.hostname.endsWith(".creem.io")) ? url.href : null;
}
