import { parse as yaml } from "yaml";
import { FileApiError, type FileApi, type FileEntry } from "./files.ts";

type Files = {
  read(path: string): Promise<string | undefined>;
  list(prefix: string): Promise<FileEntry[]>;
};

export class SubmissionBlocked extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export type SubmissionPlan = {
  portal: string;
  uploads: { path: string; revision: string }[];
};

export function submissionFiles(files: FileApi): Files {
  return {
    list: files.list,
    async read(path) {
      try { return await files.read(path); } catch (e) {
        if (e instanceof FileApiError && e.status === 404) return undefined;
        throw e;
      }
    },
  };
}

const record = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const pathUnder = (value: unknown, folder: string): value is string =>
  typeof value === "string" && value === value.trim() && value.startsWith(folder + "/") && !/[\\\x00-\x1f\x7f]/.test(value) &&
  value.split("/").every((s) => s && !s.startsWith("."));
const entries = (value: unknown) => Array.isArray(value) ? value.flatMap((x) => record(x) ?? []) : [];

/** Read the stored checklist and bind each upload to its current storage revision. */
export async function prepareSubmission(tender: string, files: Files): Promise<SubmissionPlan> {
  const dir = `tenders/${tender}/`;
  const rawDeal = await files.read(dir + "deal.json");
  let deal: Record<string, unknown> | undefined;
  try { deal = record(JSON.parse(rawDeal ?? "null")); } catch {}
  if (!deal || typeof deal.approved_at !== "string" || !Number.isFinite(Date.parse(deal.approved_at)))
    throw new SubmissionBlocked("not_approved", "Approve the application first.");

  const md = await files.read(dir + "application.md");
  const fm = md?.match(/^---\r?\n([\s\S]*?)\r?\n---[^\S\r\n]*(?:\r?\n|$)/)?.[1];
  let app: Record<string, unknown> | undefined;
  try { if (fm) app = record(yaml(fm)); } catch {}
  if (!app || !Array.isArray(app.docs))
    throw new SubmissionBlocked("invalid_application", "The application is missing or its document checklist could not be read.");
  if (app.method !== "portal" || typeof app.where !== "string" || !URL.canParse(app.where) ||
      !/^https?:$/.test(new URL(app.where).protocol))
    throw new SubmissionBlocked("manual_submission", "Use the guided submission steps for this application.");

  const docs = entries(app.docs);
  if (docs.length !== app.docs.length || docs.some((doc) =>
    typeof doc.name !== "string" || !doc.name.trim() || !["drafted", "needs-you"].includes(String(doc.state))))
    throw new SubmissionBlocked("invalid_application", "The application has an invalid document checklist.");

  const approved = entries(deal.approved);
  const provided = entries(deal.provided);
  const [drafts, documents] = await Promise.all([
    docs.some((doc) => doc.state === "drafted") ? files.list(dir + "drafts/") : [],
    provided.some((doc) => doc.file) ? files.list("documents/") : [],
  ]);
  const revisions = new Map([...drafts, ...documents].map((file) => [file.path, file.updated]));
  const uploads: SubmissionPlan["uploads"] = [];
  const blockers: string[] = [];

  for (const doc of docs) {
    if (doc.state === "drafted") {
      // Older checklists also used a leading ./ on relative paths.
      const file = typeof doc.file === "string" ? doc.file.replace(/^\.\//, "") : null;
      const path = pathUnder(file, "drafts") ? dir + file : "";
      const revision = revisions.get(path);
      if (!revision) blockers.push(`Missing draft: ${doc.name}.`);
      else if (!approved.some((item) => item.file === file && item.revision === revision))
        blockers.push(`Review and approve the current draft: ${doc.name}.`);
      else uploads.push({ path, revision });
    } else {
      const item = provided.find((item) => item.name === doc.name);
      const file = item?.file;
      const revision = pathUnder(file, "documents") ? revisions.get(file) : undefined;
      if (typeof file === "string" && revision) uploads.push({ path: file, revision });
      else if (doc.needed !== "on-request") blockers.push(item && !file
        ? `You chose to send ${doc.name} yourself. Upload it for the agent or submit the bid yourself.`
        : `Upload the required document: ${doc.name}.`);
    }
  }
  if (blockers.length) throw new SubmissionBlocked("submission_not_ready", blockers.join(" "));
  return { portal: app.where, uploads };
}

/** A queued or in-progress run must use the same portal and file versions it started with. */
export async function checkSubmission(tender: string, files: Files, approved: SubmissionPlan): Promise<void> {
  const current = await prepareSubmission(tender, files);
  if (current.portal !== approved.portal || current.uploads.length !== approved.uploads.length ||
      current.uploads.some(({ path, revision }, i) => path !== approved.uploads[i].path || revision !== approved.uploads[i].revision))
    throw new SubmissionBlocked("submission_changed", "The portal or submission files changed. Review the application and start a new run.");
}
