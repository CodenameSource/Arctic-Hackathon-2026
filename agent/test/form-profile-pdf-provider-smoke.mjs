import assert from "node:assert/strict";
import { once } from "node:events";
import { fixtureOwner, fixtureOther, serveChemnitzFixture } from "./chemnitz-form-fixture.mjs";

const {server,url,prompts,writes}=await serveChemnitzFixture(0,{form:true,pilot:false,evidence:true,realModel:true});
try {
  const tender="chemnitz";
  const request = (path, token=fixtureOwner, body) => fetch(url+path,{
    method:body?"POST":"GET",headers:{authorization:`Bearer ${token}`,...(body?{"content-type":"application/json"}:{})},
    ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(110_000),
  });
  const context={page:"document",tender,section:"register",draft:{fields:{},readOnly:false}};
  const draftPath=`/v1/tenders/${tender}/official-form-draft`;
  const chat={text:"Fill from profile & documents",context,fillFromSources:true};
  const before=await request(draftPath);
  assert.equal(before.status,200);
  assert.equal((await before.json()).answers,null);
  assert.equal((await request("/v1/agent/chat",fixtureOther,chat)).status,404);
  const response=await request("/v1/agent/chat",fixtureOwner,chat);
  console.log("Synthetic real-provider HTTP status:",response.status);
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.autoApply,undefined);
  assert.equal(result.action?.kind,"suggest_edit");
  assert.equal(result.action?.field,"registration");
  assert.equal(result.action?.value,"HRB 482919");
  assert.match(result.reply,/Synthetic register.pdf/);
  assert.equal(prompts.at(-1)?.evidenceOnly,true);
  assert.equal((await (await request(draftPath)).json()).answers,null);
  assert.equal(writes.length,0);
  console.log("Real-provider synthetic PDF PASS: exact registry value and verified citation; no writes.");
} finally {
  server.close();
  await once(server,"close");
}
