import test from "node:test";
import assert from "node:assert/strict";
import {classifyReply,parseExistingChatMessages} from "../src/lib/star-inbound.ts";
test("explicit payment preferences, opt out and dispute",()=>{
 assert.equal(classifyReply("À vista"),"full_payment");
 assert.equal(classifyReply("Quero parcelar"),"installments");
 assert.equal(classifyReply("En cuotas"),"installments");
 assert.equal(classifyReply("Não me mande mensagens"),"opt_out");
 assert.equal(classifyReply("Já paguei"),"paid_claim");
 assert.equal(classifyReply("Não reconheço essa dívida"),"dispute");
 for(const s of ["não quero parcelar","quanto fica parcelado?","1","não consigo pagar à vista","ele disse à vista"])assert.equal(classifyReply(s),"other");
});
test("reject unrelated chats, LID, pending delivery, media and stale messages",()=>{
 const phone="5511999999999",now=Date.now();
 const m={id:"false_"+phone+"@c.us_ABC",from:phone+"@c.us",fromMe:false,body:"À vista",timestamp:Math.floor(now/1000),hasMedia:false};
 const r=parseExistingChatMessages([m,{...m,from:"5511888888888@c.us"},{...m,id:"false_123@lid_ABC"},{...m,hasMedia:true},{...m,timestamp:1},{...m,id:"true_"+phone+"@c.us_X",fromMe:true,ack:0}],phone,now);
 assert.equal(r.messages.length,1);assert.equal(r.ignored,5);assert.equal(r.messages[0].intent,"full_payment");
});
