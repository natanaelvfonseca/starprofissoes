import test from "node:test";
import assert from "node:assert/strict";
import {exactFinancialPhone,matchFinancialPhone} from "../src/lib/star-inbox-financial-context.ts";
const row={id:"one",phone:"+55 (11) 99999-9999"};
test("exact contact match only, without country or ninth-digit guesses",()=>{
 assert.equal(matchFinancialPhone("+5511999999999",[row]).candidate?.id,"one");
 assert.equal(matchFinancialPhone("+11999999999",[row]).status,"not_found");
 assert.equal(matchFinancialPhone("+551199999999",[row]).status,"not_found");
 assert.equal(matchFinancialPhone("5511999999999@lid",[row]).status,"unidentified");
 assert.equal(exactFinancialPhone("phone 5511999999999"),null);
});
test("shared phone or multiple debt records require review",()=>{
 assert.deepEqual(matchFinancialPhone("+5511999999999",[row,{...row,id:"two"}]),{status:"ambiguous",candidate:null});
 assert.deepEqual(matchFinancialPhone(null,[row]),{status:"unidentified",candidate:null});
});
