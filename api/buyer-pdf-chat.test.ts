import test from "node:test"
import assert from "node:assert/strict"
import { parseChatContext } from "./chat-context.ts"

test("verified PDF context is document-only and cannot carry editable form state", () => {
  const valid = { page: "document", tender: "rfp", original: "a".repeat(32) }
  assert.deepEqual(parseChatContext(valid), valid)
  for (const patch of [{page:"buyer"}, {page:"settings"}, {original:"../thing"}, {draft:{}}, {section:"register"}])
    assert.equal(parseChatContext({...valid, ...patch}), null)
})
