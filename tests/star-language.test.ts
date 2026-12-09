import test from "node:test";
import assert from "node:assert/strict";
import {resolveFinancialLanguage} from "../src/lib/star-language.ts";
import {qualificationTemplate} from "../src/lib/star-daily-portfolio.ts";
test("Português é o padrão independentemente de coluna legada",()=>{
 for(const x of ["SIM","NÃO","Sí","",null,"ARS","BRL","unknown"])assert.deepEqual(resolveFinancialLanguage(x,null),{language:"pt",source:"default"});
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
