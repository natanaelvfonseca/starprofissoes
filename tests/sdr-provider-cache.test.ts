import test from "node:test";
import assert from "node:assert/strict";
import {createSdrReadCache} from "../src/lib/sdr-provider-cache.ts";
test("deduplica consultas concorrentes e expira estado de apresentação",async()=>{
 let time=0,calls=0;const cache=createSdrReadCache<number>(3000,100,()=>time);
 const load=async()=>++calls;
 assert.deepEqual(await Promise.all([cache.read("unitA",load),cache.read("unitA",load),cache.read("unitB",load)]),[1,1,2]);
 assert.equal(await cache.read("unitA",load),1);
 time=3001;assert.equal(await cache.read("unitA",load),3);
});
test("não guarda falhas nem permite repopular depois de invalidar",async()=>{
 const cache=createSdrReadCache<string>(1000);
 await assert.rejects(cache.read("x",async()=>{throw Error("timeout")}));
 let resolve!:(v:string)=>void;
 const old=cache.read("x",()=>new Promise(r=>{resolve=r}));
 await Promise.resolve();cache.invalidate("x");
 assert.equal(await cache.read("x",async()=>"fresh"),"fresh");
 resolve("old");await old;
 assert.equal(await cache.read("x",async()=>"wrong"),"fresh");
});
