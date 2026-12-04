import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

test("real form-review handler fails closed without model credentials and the runtime is read-only", async () => {
  const dir = await mkdtemp(join(tmpdir(),"ct-review-tools-"))
  try {
    process.env.AGENT_API_KEY = "local-form-review-fixture"
    process.env.AGENT_STATE_DIR = dir
    delete process.env.ANTHROPIC_API_KEY
    const { app } = await import("../server.ts")
    const { options } = await import("../runtime.ts")
    const org = "00000000-0000-4000-8000-000000000001"
    const req = (auth: boolean) => app.request("/agent/form-review", {
      method:"POST", headers:{ "content-type":"application/json", ...(auth ? {authorization:"Bearer local-form-review-fixture"} : {}) },
      body:JSON.stringify({org,tender:"chemnitz",text:"Synthetic local check"}),
    })
    assert.equal((await req(false)).status,401)
    const refused = await req(true)
    assert.equal(refused.status,503)
    assert.match((await refused.json()).error,/not configured/)
    const runtime = options(org,{} as Parameters<typeof options>[1],undefined,"low",undefined,false,[],true)
    assert.deepEqual(runtime.allowedTools,["mcp__tendora__list_files","mcp__tendora__read_file"])
    assert.deepEqual(Object.keys(runtime.mcpServers ?? {}),["tendora"])
    assert.deepEqual(runtime.tools,[])
    assert.equal(runtime.persistSession,false)
    assert.equal(runtime.permissionMode,"dontAsk")
  } finally { await rm(dir,{recursive:true,force:true}) }
})
