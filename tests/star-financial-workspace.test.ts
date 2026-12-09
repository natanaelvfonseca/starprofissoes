import test from "node:test";
import assert from "node:assert/strict";
import {parseManualEntry,parsePromiseAmount} from "../src/lib/star-financial-workspace.ts";
test("manual entries cannot request an external send",()=>{
 assert.equal(parseManualEntry({kind:"send",content:"x",channel:"other"}),null);
 assert.equal(parseManualEntry({kind:"outbound",content:"x",channel:"internal"}),null);
 assert.equal(parseManualEntry({kind:"inbound",content:"x",channel:"whatsapp"}),null);
 assert.deepEqual(parseManualEntry({kind:"note",content:" teste "}),{kind:"note",content:"teste",channel:"internal"});
 assert.deepEqual(parseManualEntry({kind:"inbound",content:"registrado",channel:"phone"}),{kind:"inbound",content:"registrado",channel:"phone"});
});
test("manual entry size and empty content",()=>{
 for(const content of ["","  ","x".repeat(3001),null])assert.equal(parseManualEntry({kind:"note",content}),null);
});
test("promise amount rejects ambiguity and invalid values",()=>{
 assert.equal(parsePromiseAmount("350,25"),350.25);
 for(const value of ["1.234,56","-1","0","1e3","Infinity","1000000001","0.001"])assert.equal(parsePromiseAmount(value),null);
});
