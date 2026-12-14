import test from "node:test";
import assert from "node:assert/strict";
import {automaticFollowup,inSdrSendWindow,confirmedProviderMessage} from "../src/lib/sdr-autonomous.ts";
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
