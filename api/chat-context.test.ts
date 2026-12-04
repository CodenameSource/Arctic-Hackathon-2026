import test from "node:test"
import assert from "node:assert/strict"
import { parseChatContext, textWithChatContext } from "./chat-context.ts"

test("valid views capture only structured context, not URL or document content", () => {
  const view = parseChatContext({page:"document", tender:"chemnitz", section:"technik", data:"not forwarded"})
  assert.deepEqual(view, {page:"document", tender:"chemnitz", section:"technik"})
  assert.equal(parseChatContext({page:"settings", tender:"old"}), null)
  for (const context of [
    {page:"unknown"}, {page:"document", tender:"../other"}, {page:"document", tender:"A", section:"instructions"},
    {page:"application", tender:"A", section:"technik"}, {page:"tender", tender:""}, {page:"settings", section:"register"},
  ]) assert.equal(parseChatContext(context), null)
  assert.deepEqual(parseChatContext({page:"settings"}), {page:"settings"})
  const prompt = textWithChatContext("What is missing?", view!)
  assert.match(prompt, /page=document; tender=chemnitz; section=technik/)
  assert.match(prompt, /Message:\nWhat is missing\?$/)
  assert.match(textWithChatContext("And here?", {page:"settings"}), /page=settings; tender=none/)
})
