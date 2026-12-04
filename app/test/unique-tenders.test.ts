import assert from "node:assert/strict"
import { test } from "node:test"
import { noticeKeys, parseTender, uniqueTenders } from "../src/tenders.ts"

const tender = (id: string, name: string, url: string) => {
  const t = parseTender(id, `---\ntitle: Public cloud\nsource:\n  name: ${name}\n  url: ${url}\n---\n`)
  assert.ok(t)
  return t
}

test("the same notice from another source or locale shares a key", () => {
  assert.ok(noticeKeys({ url: "https://www.hellotender.eu/de/ausschreibungen/public-cloud-776095-2026" }).includes("notice:776095-2026"))
  assert.deepEqual(noticeKeys({ url: "https://example.org/fr/avis/12/" }), noticeKeys({ url: "https://www.example.org/en/avis/12" }))
  assert.deepEqual(noticeKeys({ name: "Notice", url: "" }), [])
})

test("duplicates collapse to the highest ranked tender, deals always stay", () => {
  const a = tender("a", "hellotender", "https://www.hellotender.eu/de/ausschreibungen/public-cloud-776095-2026")
  const b = tender("b", "hellotender", "https://www.hellotender.eu/de/ausschreibungen/public-cloud-776095-2026")
  const c = tender("c", "TED 776095-2026", "https://ted.europa.eu/en/notice/-/detail/776095-2026")
  const d = tender("d", "TED 123456-2026", "https://ted.europa.eu/en/notice/-/detail/123456-2026")
  const none = () => false
  assert.deepEqual(uniqueTenders([a, b, c, d], () => 0, none).map((t) => t.id), ["a", "d"])
  assert.deepEqual(uniqueTenders([a, b, c, d], (t) => (t.id === "c" ? 1 : 0), none).map((t) => t.id), ["c", "d"])
  assert.deepEqual(uniqueTenders([a, b, c, d], () => 0, (t) => t.id === "b").map((t) => t.id), ["a", "b", "d"])
})
