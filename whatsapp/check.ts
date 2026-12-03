// `node whatsapp/check.ts` — fails loudly if parsing, signing or formatting breaks.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { textMessages, toWhatsApp, validSignature } from "./server.ts";

const raw = Buffer.from('{"x":1}');
const sig = "sha256=" + createHmac("sha256", "s3cret").update(raw).digest("hex");
assert.equal(validSignature(raw, sig, "s3cret"), true);
assert.equal(validSignature(raw, sig, "other"), false);
assert.equal(validSignature(raw, undefined, "s3cret"), false);
assert.equal(validSignature(raw, "sha256=abc", "s3cret"), false);

const hook = { entry: [{ changes: [{ value: { messages: [
  { id: "wamid.1", from: "4917612345678", type: "text", text: { body: "Any new tenders?" } },
  { id: "wamid.2", from: "4917612345678", type: "image", image: {} },
  { id: "wamid.3", from: "4917612345678", type: "text", text: { body: "   " } },
], statuses: [{ id: "wamid.0", status: "read" }] } }] }] };
assert.deepEqual(textMessages(hook), [{ id: "wamid.1", from: "4917612345678", text: "Any new tenders?" }]);
assert.deepEqual(textMessages(null), []);

assert.deepEqual(toWhatsApp("## Matches\n- **Oslo** [TED](https://ted.europa.eu/x)"), ["*Matches*\n• *Oslo* TED: https://ted.europa.eu/x"]);
const long = toWhatsApp(("line\n").repeat(2000), 4000);
assert.ok(long.length === 3 && long.every((p) => p.length <= 4000));
console.log("whatsapp check ok");
