import test from "node:test";
import assert from "node:assert/strict";
import {groupedTurns,turnBatch,parseModelTurn} from "../src/lib/star-conversation-turn.ts";
import type {PilotMessage} from "../src/lib/star-pilot-response.ts";
const now=Date.now();
const m=(id:string,body:string,direction="inbound",at=now-30000):PilotMessage=>({id,body,direction,provider_id:id,has_media:false,message_at:new Date(at).toISOString()});
test("Growup-style grouping preserves all messages and prior context",()=>{
 const h=[m("first","Hola","outbound"),m("1","Oi"),m("2","Tudo bem?"),m("3","Quero negociar")];
 assert.deepEqual(groupedTurns(h),[{role:"assistant",content:"Hola"},{role:"user",content:"Oi\nTudo bem?\nQuero negociar"}]);
 assert.equal(turnBatch(h,"first",now)?.last.id,"3");
 assert.equal(turnBatch([...h,m("4","Oi","inbound",now-1000)],"first",now),null);
 assert.equal(turnBatch([...h,m("5","Resposta","outbound")],"first",now),null);
});
test("continuous conversation and previous refusal",()=>{
 const h=[m("first","Hola","outbound"),m("1","Sí"),m("2","¿Cómo podemos ayudarte?","outbound"),m("3","Quiero pagar en cuotas")];
 assert.equal(turnBatch(h,"first",now)?.batch.length,1);
 assert.equal(turnBatch([...h,m("4","No me escriban")],"first",now)?.stop,true);
});
test("validates generated text and forbids unverified numbers, dates and pressure",()=>{
 const value={action:"reply",text:"¿Preferís conversar sobre pago integral o en cuotas?",summary:"Preferência a confirmar"};
 assert.ok(parseModelTurn(value));
 assert.equal(parseModelTurn({...value,text:"Debes 500 pesos"}),null);
 assert.equal(parseModelTurn({...value,text:"Estás atrasado"}),null);
 assert.equal(parseModelTurn({...value,text:"Te iniciaremos un juicio"}),null);
 assert.equal(parseModelTurn({...value,action:"stop"})?.text,"");
});

test("polite refusal after a contextual reply ends the financial conversation",()=>{
 const h=[m("first","Hola","outbound"),m("1","Ya me enviaron la documentación"),m("2","Este contacto es del área financiera.","outbound")];
 for(const refusal of ["No no gracias","No, no, gracias.","No, gracias","Não, obrigada","Não não obrigado"]){
  assert.equal(turnBatch([...h,m("3",refusal)],"first",now)?.stop,true);
 }
 assert.equal(turnBatch([...h,m("3","No puedo pagar ahora")],"first",now)?.stop,false);
});
test("financial focus rejects generic assistance and uncertainty about known balance",()=>{
 const v={action:"reply",summary:"Consulta financeira",text:"¿O preferís consultar sobre otra cosa relacionada con tu inscripción?"};
 assert.equal(parseModelTurn(v),null);
 assert.ok(parseModelTurn({...v,text:"Gracias por aclararlo. Este contacto es del área financiera. ¿Podemos conversar sobre la situación financiera de tu inscripción?"}));
});
