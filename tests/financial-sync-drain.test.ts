import test from "node:test";
import assert from "node:assert/strict";
import { createFinancialSyncDrainer } from "../src/lib/financial-sync-drain.ts";

test("drains every batch of only the selected unit and prevents duplicate local workers", async () => {
 const seen:string[]=[]; let finish!:()=>void;
 const done=new Promise<void>(r=>finish=r);
 const start=createFinancialSyncDrainer({
  hasActiveRun:async u=>u==="tramandai",
  processBatch:async u=>{seen.push(u);if(seen.length===3){finish();return {processed:true,completed:true}}return {processed:true}},
  delay:async()=>{},onError:()=>assert.fail("unexpected error"),
 });
 assert.equal(start("tramandai"),true);
 assert.equal(start("tramandai"),false);
 await done;
 assert.deepEqual(seen,["tramandai","tramandai","tramandai"]);
});
test("waits for a leased run instead of creating a second run",async()=>{
 const waits:number[]=[];let calls=0;let finish!:()=>void;const done=new Promise<void>(r=>finish=r);
 const start=createFinancialSyncDrainer({
  hasActiveRun:async()=>true,
  processBatch:async()=>{calls++;if(calls===2){finish();return {processed:true,completed:true}}return {processed:false}},
  delay:async ms=>{waits.push(ms)},onError:()=>assert.fail("unexpected error")
 });
 start("unit");await done;assert.deepEqual(waits,[15000]);
});
test("an interrupted worker can be restarted",async()=>{
 let errors=0;let resolve!:()=>void;const done=new Promise<void>(r=>resolve=r);
 const start=createFinancialSyncDrainer({hasActiveRun:async()=>{throw Error("QA")},processBatch:async()=>({processed:false}),delay:async()=>{},onError:()=>{errors++;resolve()}});
 assert.equal(start("unit"),true);await done;await Promise.resolve();assert.equal(start("unit"),true);await Promise.resolve();assert.ok(errors>=1);
});
