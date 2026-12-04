import assert from "node:assert/strict"
import { test } from "node:test"
import { chanceBasis, parseTender } from "../src/tenders.ts"

function tender(fields: string) {
  const parsed = parseTender("fixture", `---
title: Example hosting tender
buyer: Example buyer
fit: "4"
reqs:
  - name: Hosting reference
    state: likely
    note: Evidence needed: a public-sector contract
${fields}
---`)
  assert.ok(parsed)
  return parsed
}

const documented = `odds:
  basis: Three hosting awards on TED, 2022 to 2026
  awards: 3
  bidders: 4
  file: buyers/example-buyer.md`

test("legacy tender keeps its fit and requirements when a guessed chance is discarded", () => {
  const legacy = tender("chance: 72")
  assert.equal(legacy.fit, 4)
  assert.equal(legacy.reqs[0].note, "Evidence needed: a public-sector contract")
  assert.equal(legacy.chance, null)
  assert.equal(legacy.odds, undefined)
  assert.equal(chanceBasis(legacy), "No documented buyer awards")
  assert.equal(tender("").chance, null)
})

test("a sourced estimate keeps the legacy numeric string and award history", () => {
  const supported = tender(`chance: "42"\n${documented}`)
  assert.equal(supported.chance, 42)
  assert.equal(chanceBasis(supported), "Three hosting awards on TED, 2022 to 2026")
  assert.equal(supported.odds?.file, "buyers/example-buyer.md")
  assert.equal(supported.odds?.bidders, 4)
})

test("empty, partial and zero-award odds cannot turn a guess into an estimate", () => {
  for (const odds of [
    "odds: {}",
    "odds: { basis: Awaiting award data, file: buyers/example-buyer.md }",
    "odds: { basis: No awards found, awards: 0 }",
  ]) {
    const parsed = tender(`chance: 72\n${odds}`)
    assert.equal(parsed.chance, null, odds)
    assert.equal(chanceBasis(parsed), "No documented buyer awards", odds)
  }
})

test("invalid or absent estimates preserve award evidence without defaulting to zero", () => {
  for (const chance of ["", "chance: null", 'chance: " "', "chance: false", "chance: 101", "chance: -1", "chance: .inf"]) {
    const parsed = tender(`${chance}\n${documented}`)
    assert.equal(parsed.chance, null, chance)
    assert.equal(chanceBasis(parsed), "Three hosting awards on TED, 2022 to 2026")
  }
  const zero = tender("chance: 0\nodds: { awards: 1 }")
  assert.equal(zero.chance, 0)
  assert.equal(chanceBasis(zero), "1 past award of this buyer")
})
