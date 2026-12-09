import test from "node:test";
import assert from "node:assert/strict";
import { communicationReview, neutralFinancialMessage, phoneDigits } from "../src/lib/star-communication.ts";
const row={status:"open",source_status:"reported_by_sheet",phone:"+55 (47) 99999-0000",currency_code:"BRL",open_amount:100,due_date:null,phone_count:1};
test("undated record can be prepared, without claiming lateness",()=>assert.deepEqual(communicationReview(row),[]));
test("invalid, duplicate, disputed, stale and ambiguous records are blocked",()=>{
 for(const patch of [{phone:null},{phone:"abc47999990000"},{phone_count:2},{draft_phone:"5547999990001"},{status:"paid"},{status:"disputed"},{status:"unverified"},{source_status:"not_returned"},{currency_code:"UNKNOWN"},{open_amount:0},{open_amount:null}])assert.ok(communicationReview({...row,...patch}).length);
});
test("messages do not expose debts or amounts before identity verification",()=>{
 assert.equal(phoneDigits(row.phone),"5547999990000");
 for(const lang of ["pt","es"] as const)assert.doesNotMatch(neutralFinancialMessage(lang),/dívida|deuda|atraso|vencido|R\$|ARS/i);
});
