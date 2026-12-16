import test from "node:test";
import assert from "node:assert/strict";
import {directCommercialDecision,guardCommercialReply,formatCoursePrice} from "../src/lib/sdr-commercial.ts";
const context={course:"Máquinas Pesadas",price:"1999.90",city:"Bauru",state:"SP",date:"2026-12-18",task:"inbound",maxFollowups:2,scheduledFollowups:0,hasOutbound:true};
const input=(message:string,overrides={})=>({context:{...context,...overrides},message,history:[],summary:"Quer mudar de área"});
test("preço, data e cidade exatos, sem apresentação repetida",()=>{
 assert.equal(formatCoursePrice("1999.90"),"R$ 1.999,90");
 assert.match(directCommercialDecision(input("Qual o valor?"))!.reply,/R\$ 1\.999,90/);
 assert.doesNotMatch(directCommercialDecision(input("Quanto custa o curso?"))!.reply,/assistente virtual/);
 assert.match(directCommercialDecision(input("Qual a data da turma?"))!.reply,/18\/12\/2026/);
 assert.match(directCommercialDecision(input("Qual a cidade?"))!.reply,/Bauru\/SP/);
 assert.match(directCommercialDecision(input("Qual o valor?",{hasOutbound:false}))!.reply,/assistente virtual/);
 assert.match(directCommercialDecision(input("Qual o valor?"))!.summary,/Quer mudar de área/);
});
test("perguntas complexas e objeções não viram respostas simplistas",()=>{
 for(const message of ["Quanto custa e tem desconto?","Não tenho interesse em pagar à vista","Quanto custa o curso de outra cidade?","Se eu quiser me matricular, como faço?","Não quero me matricular","Quero saber se o certificado é válido"])assert.equal(directCommercialDecision(input(message)),null,message);
});
test("matrícula afirmativa e retorno explícito com limite",()=>{
 assert.equal(directCommercialDecision(input("Quero fazer minha matrícula, como faço?"))?.action,"handoff");
 assert.equal(directCommercialDecision(input("Pode me chamar daqui a 3 dias?"))?.nextFollowupHours,72);
 assert.equal(directCommercialDecision(input("Pode me chamar daqui a 3 dias?",{scheduledFollowups:2}))?.action,"reply");
 assert.equal(directCommercialDecision(input("Pode me chamar daqui a 10 dias?")),null);
});
test("valores monetários divergentes são substituídos por resposta segura",()=>{
 const d={reply:"Posso oferecer por R$ 999,00.",summary:"Desconto não confirmado",action:"reply" as const,interest:"medium" as const,nextFollowupHours:null,evidence:[]};
 const safe=guardCommercialReply(d,input("Tem desconto?"));
 assert.match(safe.reply,/R\$ 1\.999,90/);assert.doesNotMatch(safe.reply,/R\$ 999,00/);
 assert.deepEqual(guardCommercialReply({...d,reply:"O preço é R$ 1.999,90."},input("Preço?")).reply,"O preço é R$ 1.999,90.");
});

test("desconto e parcelamento recebem esclarecimento sem prometer condição",()=>{
 const d=directCommercialDecision(input("Achei muito caro, tem desconto de 50%?"))!;
 assert.match(d.reply,/desconto confirmado/);assert.match(d.reply,/consultor/);assert.doesNotMatch(d.reply,/50%/);
 assert.match(directCommercialDecision(input("Não tenho interesse em pagar à vista, mas quero conhecer as opções."))!.reply,/parcelamento/);
});
test("retorno não solicitado é normalizado para resposta sem agendamento",()=>{
 const d={reply:"Posso ajudar com mais informações?",summary:"Retorno",action:"followup" as const,interest:"medium" as const,nextFollowupHours:24,evidence:[]};
 assert.equal(guardCommercialReply(d,input("Já trabalho na área, quero melhorar meu currículo.")).action,"reply");
 assert.equal(guardCommercialReply(d,input("Pode me chamar amanhã?")).action,"followup");
 assert.equal(guardCommercialReply(d,input("Pode me chamar amanhã?",{task:"followup"})).action,"followup");
});

test("remove somente a reapresentação isolada quando já houve atendimento",()=>{
 const d={reply:"Olá! Aqui é o assistente virtual da Star Profissões. O curso será em Bauru.",summary:"Localização",action:"reply" as const,interest:"medium" as const,nextFollowupHours:null,evidence:[]};
 assert.equal(guardCommercialReply(d,input("Onde é?")).reply,"O curso será em Bauru.");
 assert.equal(guardCommercialReply(d,input("Onde é?",{hasOutbound:false})).reply,d.reply);
});

test("estilo BH identifica a escola de forma breve e mantém demais agentes intactos",()=>{
 const natural=directCommercialDecision({...input("Qual o valor?",{hasOutbound:false}),instructions:"[ESTILO_CONVERSA_STAR_BH]"})!;
 assert.match(natural.reply,/atendimento da Star Profissões/);
 assert.doesNotMatch(natural.reply,/assistente virtual|valor cadastrado/);
 assert.match(natural.reply,/R\$ 1\.999,90/);
 assert.match(directCommercialDecision(input("Qual o valor?",{hasOutbound:false}))!.reply,/assistente virtual/);
});

test("primeiras abordagens BH usam perguntas distintas, sem inventar fatos ou se reapresentar",()=>{
 const base={...input("Preparar primeira abordagem; não houve mensagem recebida nesta solicitação.",{task:"activation",hasOutbound:false}),history:[],instructions:"[ESTILO_CONVERSA_STAR_BH]"};
 const messages=Array.from({length:4},(_,openingVariant)=>directCommercialDecision({...base,context:{...base.context,openingVariant}})!);
 assert.equal(new Set(messages.map(d=>d.reply)).size,4);
 for(const d of messages){
  assert.match(d.reply,/Star Profissões/);
  assert.match(d.reply,/Máquinas Pesadas/);
  assert.equal((d.reply.match(/\?/g)||[]).length,1);
  assert.equal(d.action,"reply");assert.equal(d.nextFollowupHours,null);
 }
 const first={...base,context:{...base.context,openingVariant:1}};
 assert.equal(directCommercialDecision({...first,context:{...first.context,hasOutbound:true}}),null);
 assert.equal(directCommercialDecision({...first,history:[{speaker:"lead",body:"Oi"}]}),null);
 assert.equal(directCommercialDecision({...first,instructions:"Outro agente"}),null);
 assert.equal(directCommercialDecision({...first,message:"Qual o preço?"}),null);
});
