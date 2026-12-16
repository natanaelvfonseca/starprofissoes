import test from "node:test";
import assert from "node:assert/strict";
import {automaticFollowup,inSdrSendWindow,confirmedProviderMessage,confirmedHistoryMessage} from "../src/lib/sdr-autonomous.ts";
import type {SdrDecision} from "../src/lib/sdr-intelligence.ts";
const reply:SdrDecision={reply:"Olá! Sou a assistente virtual da Star.",action:"reply",interest:"unknown",summary:"Contato iniciado",nextFollowupHours:null,evidence:[]};
test("follow-up limitado e cancelado ao encerrar ou transferir",()=>{
 assert.equal(automaticFollowup(reply,"activation",0,3),24);
 assert.equal(automaticFollowup(reply,"followup",1,3),null);
 assert.equal(automaticFollowup({...reply,action:"followup",nextFollowupHours:48},"inbound",1,3),48);
 assert.equal(automaticFollowup({...reply,action:"followup",nextFollowupHours:48},"inbound",3,3),null);
 for(const action of ["close","handoff"] as const)assert.equal(automaticFollowup({...reply,action},"activation",0,3),null);
});
test("horário comercial de Brasília e domingo",()=>{
 assert.equal(inSdrSendWindow(new Date("2026-12-14T11:00:00Z")),true);
 assert.equal(inSdrSendWindow(new Date("2026-12-14T22:00:00Z")),false);
 assert.equal(inSdrSendWindow(new Date("2026-12-13T14:00:00Z")),false);
});
test("não considera resposta vazia do provedor um envio confirmado",()=>{
 assert.equal(confirmedProviderMessage({key:{id:"provider-message-1"}}),"provider-message-1");
 for(const raw of [{},{status:200},{key:{id:""}},null])assert.equal(confirmedProviderMessage(raw),null);
});

test("reconciliação exige uma única mensagem própria, recente, exata e do contato certo",()=>{
 const phone="5511999999999",at=Date.parse("2026-12-16T14:00:00Z");
 const msg={key:{id:"qa-history",fromMe:true,remoteJid:phone+"@s.whatsapp.net"},message:{conversation:"Olá QA"},messageTimestamp:at/1000};
 const find=(records:unknown[])=>confirmedHistoryMessage({messages:{records}},phone,"Olá QA",at,at+2000);
 assert.equal(find([msg]),"qa-history");
 assert.equal(find([msg,msg]),"qa-history");
 assert.equal(find([msg,{...msg,key:{...msg.key,id:"other"}}]),null);
 assert.equal(find([{...msg,key:{...msg.key,fromMe:false}}]),null);
 assert.equal(find([{...msg,key:{...msg.key,remoteJid:"5511000000000@s.whatsapp.net"}}]),null);
 assert.equal(find([{...msg,messageTimestamp:at/1000-60}]),null);
 assert.equal(find([{...msg,message:{conversation:"different"}}]),null);
});
