import test from "node:test";
import assert from "node:assert/strict";
import {resolveFinancialLanguage} from "../src/lib/star-language.ts";
import {qualificationTemplate} from "../src/lib/star-daily-portfolio.ts";
test("nationality flag, not currency, determines language",()=>{
 assert.deepEqual(resolveFinancialLanguage("SIM",null),{language:"es",source:"sheet"});
 assert.deepEqual(resolveFinancialLanguage("NÃO",null),{language:"pt",source:"sheet"});
 assert.equal(resolveFinancialLanguage("Sí",null).language,"es");
 for(const x of ["",null,"ARS","BRL","unknown"])assert.equal(resolveFinancialLanguage(x,null).language,null);
});
test("confirmed preference overrides flag",()=>{
 assert.equal(resolveFinancialLanguage("SIM","pt").language,"pt");
 assert.equal(resolveFinancialLanguage("NÃO","es").language,"es");
});
test("Argentine wording and privacy",()=>{
 assert.match(qualificationTemplate("es",false),/Podés.*sos/);
 assert.match(qualificationTemplate("es",true),/indicá.*preferís.*cuotas/);
 assert.doesNotMatch(qualificationTemplate("es",false),/saldo|deuda|pendiente/);
});
