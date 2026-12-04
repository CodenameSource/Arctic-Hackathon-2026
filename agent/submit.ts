// Submit runs only: a headless browser on the buyer's portal and a line to the user, as an in-process MCP server
// like tools.ts. What the user gives as a secret (password, 2FA code) stays in this process: the model only sees a
// handle, type_secret types the value, and every tool result is scrubbed of it before the model, the run or a log sees it.
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import { z } from "zod";
import { cleanPath } from "./files.ts";
import type { FileApi } from "./files.ts";
import type { SubmissionPlan } from "./submission-readiness.ts";

export type Question = { id: string; text: string; kind: "login" | "code" | "yesno" | "confirm" | "info"; secret: boolean };
/** The public side of a run, what GET /agent/runs/:id shows. Never holds a secret. */
export type RunView = { status: string; question?: Question; log?: string[] };

const ANSWER_MS = 15 * 60_000; // then the run ends as failed, "no answer"
const SNAPSHOT_CHARS = 30_000;
/** Consent to the final submit: "yes", any case (the app's Yes button sends it). Anything else is a no. */
export const YES = /^\s*yes\s*$/i;

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (t: string): Result => ({ content: [{ type: "text", text: t }] });

export class Submit {
  /** handle → value. Read only by type_secret and redact; cleared when the run ends. */
  readonly #secrets = new Map<string, string>();
  #open?: { q: Question; resolve: (text: string) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };
  #confirmed = false; // the last confirm question was answered yes; one final click spends it
  #final = false; // a final click is in progress: its dialog ("Submit now?") is accepted, any other is dismissed
  #notes: string[] = []; // dialogs since the last tool result
  #launched?: Promise<void>;
  #browser?: Browser;
  #page?: Page;
  #dir?: string;
  #uploads = 0; // one subfolder per uploaded file across the run, so the next upload never meets a folder already there
  #attached = new Set<string>();
  #submission?: { plan: SubmissionPlan; recheck: () => Promise<void> };
  #run: RunView; #files: FileApi; #tender: string; #abort: AbortController; #answerMs: number;
  /** A progress line (already scrubbed), or undefined when the run's status or question changed. */
  onChange?: (line?: string) => void;
  /** Why the run ends early ("no answer"); the job reports it instead of the abort error. */
  failure?: string;

  constructor(run: RunView, files: FileApi, tender: string, abort: AbortController, answerMs = ANSWER_MS,
    submission?: { plan: SubmissionPlan; recheck: () => Promise<void> }) {
    this.#run = run; this.#files = files; this.#tender = tender; this.#abort = abort; this.#answerMs = answerMs;
    this.#submission = submission;
  }

  /** Each secret, and its JSON-escaped form (snapshots quote values), replaced by its handle. */
  redact(s: string): string {
    const pairs = [...this.#secrets].flatMap(([h, v]) => [[JSON.stringify(v).slice(1, -1), h], [v, h]]).filter(([v]) => v);
    for (const [v, h] of pairs.sort((a, b) => b[0].length - a[0].length)) s = s.split(v).join(`[${h}]`);
    return s;
  }

  progress(line: string): void {
    const clean = this.redact(line).slice(0, 200);
    this.#run.log = [...(this.#run.log ?? []), clean].slice(-100);
    this.onChange?.(clean);
  }

  /** Puts the question on the run and waits for POST /agent/runs/:id/answer. No answer in time ends the run. */
  ask(text: string, kind: Question["kind"], secret: boolean): Promise<string> {
    if (this.#open) return Promise.reject(new Error("a question is already open"));
    const q: Question = { id: randomUUID(), text: this.redact(text).slice(0, 1000), kind, secret: kind !== "confirm" && kind !== "yesno" && secret };
    Object.assign(this.#run, { status: "waiting", question: q });
    this.onChange?.();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#close();
        this.failure = "no answer";
        reject(new Error("no answer"));
        this.#abort.abort();
      }, this.#answerMs);
      this.#open = { q, resolve, reject, timer };
    });
  }

  /** The user's answer to the open question. False when `question` is not the open one. Never logged, never echoed. */
  answer(question: string, answer: string): boolean {
    const open = this.#open;
    if (!open || open.q.id !== question) return false;
    this.#close();
    if (open.q.secret) {
      const handle = `secret:${this.#secrets.size + 1}`;
      this.#secrets.set(handle, answer);
      open.resolve(handle);
    } else {
      if (open.q.kind === "confirm") this.#confirmed = YES.test(answer);
      open.resolve(answer);
    }
    return true;
  }

  #close(): void {
    if (this.#open) clearTimeout(this.#open.timer);
    this.#open = undefined;
    if (this.#run.status === "waiting") this.#run.status = "running";
    delete this.#run.question;
    this.onChange?.();
  }

  /** The browser starts on first use, once even when the model calls tools in parallel. */
  async #pageNow(): Promise<Page> {
    this.#launched ??= (async () => {
      this.#browser = await chromium.launch({ headless: true });
      // One fresh context per run: no cookies or storage from anywhere else, dropped with the browser.
      const ctx = await this.#browser.newContext({ acceptDownloads: false });
      ctx.setDefaultTimeout(15_000);
      ctx.setDefaultNavigationTimeout(45_000);
      ctx.on("page", (p) => this.#watch(p)); // SSO and portals open tabs: follow the newest
      await ctx.newPage();
    })();
    await this.#launched;
    if (!this.#page) throw new Error("no page open");
    return this.#page;
  }

  #watch(p: Page): void {
    this.#page = p;
    p.on("dialog", (d) => {
      const ok = this.#final;
      this.#notes.push(`dialog "${d.message()}": ${ok ? "accepted" : "dismissed"}`);
      (ok ? d.accept() : d.dismiss()).catch(() => {});
    });
    p.on("close", () => { if (this.#page === p) this.#page = p.context().pages().at(-1); });
  }

  async snapshot(): Promise<string> {
    const p = await this.#pageNow();
    const notes = this.#notes.splice(0).join("\n");
    const out = `url: ${p.url()}\ntitle: ${await p.title()}\n${notes ? `${notes}\n` : ""}${await p.ariaSnapshot({ mode: "ai" })}`;
    return out.length > SNAPSHOT_CHARS ? `${out.slice(0, SNAPSHOT_CHARS)}\n[cut: page too long]` : out;
  }

  async navigate(url: string): Promise<string> {
    if (!/^https?:$/.test(new URL(url).protocol)) throw new Error("only http and https URLs");
    await (await this.#pageNow()).goto(url, { waitUntil: "domcontentloaded" });
    return this.snapshot();
  }

  async click(ref: string, final = false): Promise<string> {
    if (final && !this.#confirmed) throw new Error("refused: ask_user kind confirm first; the final click needs a yes in this run");
    if (final) {
      this.#confirmed = false;
      await this.#submission?.recheck();
      if (this.#submission?.plan.uploads.some(({ path }) => !this.#attached.has(path)))
        throw new Error("refused: the approved submission files have not all been attached");
    }
    const p = await this.#pageNow();
    this.#final = final;
    try {
      await p.getByRef(ref).click();
      await p.waitForTimeout(500);
      await p.waitForLoadState("domcontentloaded").catch(() => {});
    } finally { this.#final = false; }
    return this.snapshot();
  }

  async type(ref: string, value: string, enter = false): Promise<string> {
    const loc = (await this.#pageNow()).getByRef(ref);
    await loc.fill(value);
    if (enter) await loc.press("Enter");
    return `typed into ${ref}`;
  }

  async typeSecret(ref: string, handle: string, enter = false): Promise<string> {
    const value = this.#secrets.get(handle);
    if (value === undefined) throw new Error(`unknown handle ${handle}: ask_user with secret true gives one`);
    const loc = (await this.#pageNow()).getByRef(ref);
    try {
      await loc.fill(value);
      if (enter) await loc.press("Enter");
    } catch { throw new Error(`could not type ${handle} into ${ref}`); } // no Playwright message: it could quote the value
    return `typed ${handle} into ${ref}`;
  }

  async select(ref: string, values: string[]): Promise<string> {
    const chosen = await (await this.#pageNow()).getByRef(ref).selectOption(values);
    return `selected ${chosen.join(", ")} in ${ref}`;
  }

  /** Org files of this tender or the deal room, downloaded to the run's temp dir (removed at the end), attached to a file input. */
  async upload(ref: string, paths: string[]): Promise<string> {
    const clean = paths.map(cleanPath);
    const other = clean.find((path) => !path.startsWith(`tenders/${this.#tender}/`) && !path.startsWith("documents/"));
    if (other) throw new Error(`${other}: only files of tenders/${this.#tender}/ and documents/`);
    const submission = this.#submission;
    const unapproved = submission && clean.find((path) => !submission.plan.uploads.some((file) => file.path === path));
    if (unapproved) throw new Error(`${unapproved}: not in the approved submission files`);
    await submission?.recheck();
    const p = await this.#pageNow();
    this.#dir ??= await mkdtemp(join(tmpdir(), "submit-"));
    const local: string[] = [];
    for (const path of clean) {
      const dir = join(this.#dir, String(this.#uploads++)); // keep the file's own name: portals show it
      await mkdir(dir);
      await writeFile(join(dir, basename(path)), await this.#files.download(path));
      local.push(join(dir, basename(path)));
    }
    await submission?.recheck();
    const loc = p.getByRef(ref);
    if (await loc.evaluate((e: any) => e.tagName === "INPUT" && e.type === "file")) await loc.setInputFiles(local);
    else {
      // a styled button that opens the file chooser
      const [chooser] = await Promise.all([p.waitForEvent("filechooser"), loc.click()]);
      await chooser.setFiles(local);
    }
    for (const path of clean) this.#attached.add(path);
    return `attached ${paths.join(", ")} to ${ref}`;
  }

  /** The page, form fields blanked, to tenders/<id>/submission/<name>.png: the receipt for the user. */
  async screenshot(name: string): Promise<string> {
    const p = await this.#pageNow();
    const path = `tenders/${this.#tender}/submission/${name}.png`;
    await this.#files.write(path, await p.screenshot({ fullPage: true, mask: [p.locator("input, textarea")] }));
    return `saved ${path}`;
  }

  /** End of run: drop the secrets, the open question, the browser and the downloads. */
  async close(): Promise<void> {
    const open = this.#open;
    this.#close();
    open?.reject(new Error("run ended"));
    this.#secrets.clear();
    this.#confirmed = false;
    await this.#launched?.catch(() => {}); // a browser still starting is closed too
    await this.#browser?.close().catch(() => {});
    this.#browser = this.#page = undefined;
    if (this.#dir) await rm(this.#dir, { recursive: true, force: true });
  }

  /** Every result and error is scrubbed of secrets; Playwright errors are cut to their first lines. */
  async #safe(fn: () => Promise<string>): Promise<Result> {
    try { return text(this.redact(await fn())); } catch (e) {
      return { ...text(this.redact(String(e instanceof Error ? e.message : e)).split("\n").slice(0, 3).join("\n")), isError: true };
    }
  }

  /** The MCP server the submit run gets, `portal`. */
  tools() {
    return createSdkMcpServer({ name: "portal", version: "0.1.0", alwaysLoad: true, tools: this.toolDefs() });
  }

  toolDefs() {
    const ref = z.string().describe("an element's ref from the latest snapshot, e.g. e12");
    const tender = this.#tender;
    return [
      tool("navigate", "Open an http(s) URL in the browser. Returns the page like snapshot.",
        { url: z.string() }, ({ url }) => this.#safe(() => this.navigate(url))),
      tool("snapshot", "The current page: URL, title and its accessibility tree. Elements carry [ref=...] for click, type, select, upload and type_secret.",
        {}, () => this.#safe(() => this.snapshot()), { annotations: { readOnlyHint: true } }),
      tool("click", "Click an element. Returns the page after it. The click that sends the bid must set final: true; it is refused unless the user answered yes to a confirm question in this run.",
        { ref, final: z.boolean().optional() }, ({ ref, final }) => this.#safe(() => this.click(ref, final))),
      tool("type", "Fill a text field with plain, non-secret text (replaces what is there). enter: true presses Enter after.",
        { ref, text: z.string(), enter: z.boolean().optional() }, ({ ref, text, enter }) => this.#safe(() => this.type(ref, text, enter))),
      tool("type_secret", "Type a secret the user gave into a field, by its handle from ask_user (e.g. secret:1). You never see the value.",
        { ref, handle: z.string(), enter: z.boolean().optional() }, ({ ref, handle, enter }) => this.#safe(() => this.typeSecret(ref, handle, enter))),
      tool("select", "Choose options of a select, by value or label.",
        { ref, values: z.array(z.string()).min(1) }, ({ ref, values }) => this.#safe(() => this.select(ref, values))),
      tool("upload", `Attach organisation files (paths under tenders/${tender}/ or documents/) to a file input, or to the button that opens the file chooser.`,
        { ref, files: z.array(z.string()).min(1) }, ({ ref, files }) => this.#safe(() => this.upload(ref, files))),
      tool("screenshot", `Save a picture of the page, form fields blanked, to tenders/${tender}/submission/<name>.png (e.g. name receipt). You do not see it.`,
        { name: z.string().regex(/^[a-z0-9-]{1,40}$/) }, ({ name }) => this.#safe(() => this.screenshot(name))),
      tool("ask_user", "Ask the user and wait for the answer (up to 15 minutes, then the run ends). kind: login (username, or password with secret true), code (2FA or SMS code, secret true), yesno (a go-or-not decision before the final one: the user answers with a Yes or a No button), confirm (the user answers yes or no before the final submit; only yes allows it), info (anything else). A secret answer comes back as a handle for type_secret, never as the value.",
        { text: z.string().max(1000), kind: z.enum(["login", "code", "yesno", "confirm", "info"]), secret: z.boolean().optional() },
        ({ text: q, kind, secret }) => this.#safe(async () => {
          const a = await this.ask(q, kind, secret ?? false);
          if (kind !== "confirm" && kind !== "yesno" && secret) return `${a}: pass it to type_secret`;
          if (kind === "confirm") return this.#confirmed ? `yes: you may click the final submit with final: true` : `not yes (${JSON.stringify(a)}): do not submit; stop`;
          return a;
        })),
      tool("progress", "Post one short progress line the user sees live, e.g. \"Logged in\", \"Uploaded 2 of 4 documents\". Never a secret.",
        { line: z.string().max(200) }, ({ line }) => this.#safe(async () => (this.progress(line), "posted"))),
    ];
  }
}
