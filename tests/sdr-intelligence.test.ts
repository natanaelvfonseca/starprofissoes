import test from "node:test";
import assert from "node:assert/strict";
import {stopDecision,parseSdrDecision,parseSdrProviderDecision,redactScenario,sdrAgentInput} from "../src/lib/sdr-intelligence.ts";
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
test("objeção específica não encerra nem suprime contato",()=>{
 for(const m of ["Não tenho interesse em pagar à vista, mas quero conhecer as opções.","Não quero receber boleto agora.","Não tenho interesse nesse preço, posso parcelar?","Não me mande áudio."])assert.equal(stopDecision(m),null,m);
 for(const m of ["Não quero receber mensagens","Não quero mais receber mensagens","Não tenho interesse no curso, obrigado.","Não tenho interesse.","Sem interesse"])assert.equal(stopDecision(m)?.action,"close",m);
});
test("idade declarada de menor exige atendimento humano sem confundir experiência",()=>{
 for(const m of ["Tenho 15 anos, posso me matricular?","Estou com 17 anos.","Sou de menor"])assert.equal(stopDecision(m)?.action,"handoff",m);
 for(const m of ["Tenho 15 anos de experiência.","Tenho 18 anos, posso me matricular?"])assert.equal(stopDecision(m),null,m);
});

test("modelo com intenção explícita de retorno e ação reply é normalizado sem aceitar prazo inválido",()=>{
 const d={reply:"Ainda tem interesse?",action:"reply",interest:"unknown",summary:"Retorno",nextFollowupHours:24,evidence:[]};
 assert.equal(parseSdrProviderDecision(JSON.stringify(d),[]).action,"followup");
 assert.equal(parseSdrProviderDecision(JSON.stringify(d),[]).nextFollowupHours,24);
 assert.throws(()=>parseSdrProviderDecision(JSON.stringify({...d,nextFollowupHours:999}),[]));
 assert.throws(()=>parseSdrProviderDecision(JSON.stringify({...d,nextFollowupHours:"24"}),[]));
 assert.throws(()=>parseSdrProviderDecision(JSON.stringify({...d,evidence:["unknown"]}),[]));
});
