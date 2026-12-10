import test from "node:test";
import assert from "node:assert/strict";
import {stopDecision,parseSdrDecision,redactScenario,sdrAgentInput} from "../src/lib/sdr-intelligence.ts";
test("recusa e pedido humano têm decisão determinística",()=>{
 for(const m of ["Não me chame","Não tenho interesse","Pare de enviar mensagens","número errado"])assert.equal(stopDecision(m)?.action,"close");
 assert.equal(stopDecision("Quero falar com um consultor")?.action,"handoff");
 assert.equal(stopDecision("Qual é o preço?"),null);
});
test("decisões validam referências e prazos",()=>{
 const id="11111111-1111-4111-8111-111111111111";
 const d={reply:"Podemos falar amanhã?",action:"followup",interest:"medium",summary:"Retorno",nextFollowupHours:24,evidence:[id]};
 assert.equal(parseSdrDecision(JSON.stringify(d),[id]).nextFollowupHours,24);
 assert.throws(()=>parseSdrDecision(JSON.stringify(d),[]));
 assert.throws(()=>parseSdrDecision(JSON.stringify({...d,nextFollowupHours:null}),[id]));
 assert.throws(()=>parseSdrDecision(JSON.stringify({...d,reply:"Envie um PIX"}),[id]));
});
test("configuração limitada e dados numéricos/email removidos",()=>{
 assert.equal(sdrAgentInput.safeParse({name:"SDR",instructions:"Converse com respeito",maxFollowups:4}).success,false);
 assert.equal(redactScenario("teste pessoa@example.invalid 11999999999").includes("11999999999"),false);
 assert.equal(redactScenario("teste pessoa@example.invalid").includes("@"),false);
});
