import test from "node:test";
import assert from "node:assert/strict";
import {brazilFinancialPhone,caezStopOrReview,asksBalance,CAEZ_FIRST_MESSAGE} from "../src/lib/star-caez-agent.ts";
test("normaliza telefone brasileiro sem adivinhar dígitos",()=>{
 assert.equal(brazilFinancialPhone("(47) 99999-0000"),"5547999990000");
 assert.equal(brazilFinancialPhone("+55 47 99999-0000"),"5547999990000");
 assert.equal(brazilFinancialPhone("5491123456789"),null);
 assert.equal(brazilFinancialPhone("4799990000"),null);
});
test("interrupção e encaminhamento não dependem do modelo",()=>{
 for(const t of ["não, obrigada","número errado","não quero conversar","pare de cobrar"])assert.equal(caezStopOrReview(t),"stop");
 for(const t of ["já paguei","não reconheço","quero falar com humano","sou menor"])assert.equal(caezStopOrReview(t),"handoff");
 assert.equal(caezStopOrReview("",true),"handoff");
 assert.equal(caezStopOrReview("quero parcelar"),null);
});
test("abordagem não revela dívida e reconhece consulta de saldo",()=>{
 assert.doesNotMatch(CAEZ_FIRST_MESSAGE,/dívida|vencid|atraso|R\$|posso conversar|autoriza/i);
 assert.match(CAEZ_FIRST_MESSAGE,/não receber mensagens/);
 assert.ok(asksBalance("Qual é o valor total?"));
 assert.ok(asksBalance("Quanto devo?"));
 assert.equal(asksBalance("Bom dia"),false);
});
