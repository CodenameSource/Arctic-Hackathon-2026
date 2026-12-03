// Self-check for the parts that need no network: node agent/check.ts
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guard, inside, orgDir } from "./runtime.ts";

const root = mkdtempSync(join(tmpdir(), "org-"));
mkdirSync(join(root, "tenders"));
symlinkSync("/etc", join(root, "escape"));

assert.equal(inside(root, "profile.md"), true);
assert.equal(inside(root, "tenders/x.md"), true);
assert.equal(inside(root, join(root, "tenders", "x.md")), true);
assert.equal(inside(root, "."), true);
assert.equal(inside(root, "../other/profile.md"), false);
assert.equal(inside(root, "/etc/passwd"), false);
assert.equal(inside(root, "escape/passwd"), false, "symlink out of the folder");

const can = guard(root);
const opts = { signal: new AbortController().signal } as Parameters<typeof can>[2];
assert.equal((await can("Write", { file_path: "tenders/a.md", content: "" }, opts)).behavior, "allow");
assert.equal((await can("Read", { file_path: "/Users" }, opts)).behavior, "deny");
assert.equal((await can("Glob", { pattern: "**/*.md" }, opts)).behavior, "allow");
assert.equal((await can("Grep", { pattern: "x", path: "/" }, opts)).behavior, "deny");
assert.equal((await can("Bash", { command: "ls" }, opts)).behavior, "deny");
assert.equal((await can("mcp__keenable__search_web_pages", { query: "x" }, opts)).behavior, "allow");
assert.equal((await can("mcp__keenable__delete_monitor", { id: "x" }, opts)).behavior, "deny");

assert.throws(() => orgDir("../etc"));
assert.throws(() => orgDir("Verda"));
assert.ok(orgDir("verda").endsWith("/verda"));
console.log("ok");
