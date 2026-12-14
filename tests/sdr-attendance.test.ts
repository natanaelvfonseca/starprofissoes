import test from "node:test";
import assert from "node:assert/strict";
import {redactOperationalText,constrainOperationalDecision,sdrDraftInput} from "../src/lib/sdr-attendance.ts";
import type {SdrDecision} from "../src/lib/sdr-intelligence.ts";
test("atendimento minimiza dados identificadores presentes no contexto",()=>{
 const text=redactOperationalText("Ana (QA) pediu retorno. ana@example.invalid 11999991234","Ana (QA)");
 assert.ok(!text.includes("Ana (QA)")&&!text.includes("@")&&!text.includes("11999991234"));
});
test("proposta não excede os limites de retorno",()=>{
 const d:SdrDecision={reply:"Posso ajudar?",action:"followup",interest:"medium",summary:"Retorno solicitado",nextFollowupHours:24,evidence:[]};
 assert.equal(constrainOperationalDecision(d,true).action,"followup");
 assert.equal(constrainOperationalDecision(d,false).action,"reply");
 assert.equal(constrainOperationalDecision(d,false).nextFollowupHours,null);
});
test("API aceita somente solicitação de proposta, não disparo",()=>{
 const id="11111111-1111-4111-8111-111111111111";
 assert.equal(sdrDraftInput.safeParse({jobId:id,requestId:id,message:"",reviewed:true}).success,true);
 assert.equal(sdrDraftInput.safeParse({jobId:id,requestId:id,message:"",reviewed:true,send:true}).success,false);
 assert.equal(sdrDraftInput.safeParse({jobId:id,requestId:id,message:""}).success,false);
});
test("retorno proibido não promete agendamento ao lead",()=>{
 const d:SdrDecision={reply:"Volto daqui a sete dias!",action:"followup",interest:"medium",summary:"Pediu retorno",nextFollowupHours:168,evidence:[]};
 const safe=constrainOperationalDecision(d,false);
 assert.equal(safe.action,"reply");
 assert.match(safe.reply,/Não consigo agendar/);
 assert.equal(safe.nextFollowupHours,null);
 assert.match(safe.summary,/Retorno não agendado/);
});
