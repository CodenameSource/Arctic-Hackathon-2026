import { createHash } from "node:crypto";
import * as db from "./db.ts";

type Report = { report: string; sources: string[] };
type Assessment = Report & { id: string; event_id: string; completed_at: string; creem_customer_id?: string };
export type Metering = "disabled" | "unmapped" | "reported" | "pending";

export function qualificationReport(input: Record<string, unknown>): Report | undefined {
  const { report, sources } = input;
  if (typeof report !== "string" || !report.trim() || report.length > 12_000) return;
  if (!Array.isArray(sources) || !sources.length || sources.length > 10) return;
  const urls: string[] = [];
  for (const source of sources) {
    if (typeof source !== "string" || source.length > 2_000) return;
    try {
      const url = new URL(source);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return;
      urls.push(url.href);
    } catch { return; }
  }
  return { report: report.trim(), sources: [...new Set(urls)] };
}

export function qualificationPath(tender: string, id: string) {
  return `tenders/${tender}/qualifications/${id}.json`;
}

export async function readQualification(org: string, path: string): Promise<Assessment | undefined> {
  const raw = await db.readFile(org, path);
  return raw === undefined ? undefined : JSON.parse(raw);
}

export async function saveQualification(org: db.Row, path: string, id: string, report: Report) {
  const event_id = "qualification-" + createHash("sha256").update(JSON.stringify([org.id, path])).digest("hex");
  const assessment: Assessment = { id, event_id, completed_at: new Date().toISOString(), ...report };
  if (org.creem_customer_id) assessment.creem_customer_id = org.creem_customer_id;
  const created = await db.createFile(org.id, path, JSON.stringify(assessment), "application/json");
  const stored = created ? assessment : await readQualification(org.id, path);
  if (!stored) throw new Error("Could not read the saved qualification assessment.");
  return { assessment: stored, created };
}

/** Send only the saved assessment's stable identity, completion time and the org's mapped customer. */
export async function reportQualification(org: db.Row, assessment: Assessment): Promise<Metering> {
  const key = process.env.CREEM_QUALIFICATION_TEST_API_KEY;
  if (!key) return "disabled";
  if (!/^creem_test_[\w-]+$/.test(key)) return "pending";
  const { event_id, completed_at: timestamp } = assessment;
  const customer_id = assessment.creem_customer_id ?? org.creem_customer_id;
  if (!customer_id) return "unmapped";
  if (!/^qualification-[a-f0-9]{64}$/.test(event_id) || !Number.isFinite(Date.parse(timestamp))) return "pending";
  try {
    const response = await fetch("https://test-api.creem.io/v1/events/ingest", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify({ events: [{
        name: "qualification.completed", event_id, customer_id, timestamp,
      }] }),
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (response.status !== 202) return "pending";
    const { accepted, event_ids, warnings } = await response.json();
    return accepted === 1 && event_ids?.[0] === event_id && !warnings?.length ? "reported" : "pending";
  } catch {
    return "pending";
  }
}
