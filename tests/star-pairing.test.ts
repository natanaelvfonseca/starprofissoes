import test from "node:test";
import assert from "node:assert/strict";
import { recoverPairing } from "../src/lib/star-pairing.ts";
function scenario(states:string[]) {
  const calls:string[]=[];
  return {calls,ops:{
    read:async()=>{calls.push("read");return states.shift()??"FAILED";},
    stop:async()=>{calls.push("stop");},
    start:async()=>{calls.push("start");},
    delay:async()=>{calls.push("delay");}
  }};
}
test("expired QR stops failed session then starts and waits for QR",async()=>{
 const {calls,ops}=scenario(["FAILED","STOPPED","STOPPED","SCAN_QR_CODE"]);
 assert.equal(await recoverPairing("FAILED",ops),"SCAN_QR_CODE");
 assert.deepEqual(calls,["stop","read","delay","read","start","read","delay","read"]);
});
test("connected, starting and QR sessions are preserved",async()=>{
 for(const state of ["WORKING","STARTING","SCAN_QR_CODE"]){
  const {calls,ops}=scenario([]);
  assert.equal(await recoverPairing(state,ops),state);
  assert.deepEqual(calls,[]);
 }
});
test("stopped session starts once; persistent failure does not trigger repeated starts",async()=>{
 const {calls,ops}=scenario([]);
 await assert.rejects(recoverPairing("STOPPED",ops));
 assert.equal(calls.filter(x=>x==="start").length,1);
 assert.equal(calls.filter(x=>x==="stop").length,0);
});
test("failure to stop never starts over an existing failed session",async()=>{
 const {calls,ops}=scenario([]);
 await assert.rejects(recoverPairing("FAILED",ops));
 assert.equal(calls.filter(x=>x==="start").length,0);
});
