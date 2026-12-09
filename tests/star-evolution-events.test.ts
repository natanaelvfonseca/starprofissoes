import test from "node:test";
import assert from "node:assert/strict";
import {financialEvolutionName,financialEvolutionMessage,financialEvolutionAck,evolutionRecords} from "../src/lib/star-evolution-events.ts";
import {parseInboxMessage,parseInboxAck} from "../src/lib/star-received-inbox.ts";
const session="star_fin_12345678_1234567890abcdef";
const now=Date.now();
const msg={key:{remoteJid:"5511999990000@s.whatsapp.net",fromMe:false,id:"QA123"},message:{conversation:"Olá"},messageTimestamp:Math.floor(now/1000),pushName:"Aluno QA"};
test("only dedicated financial instance names accepted",()=>{
 assert.ok(financialEvolutionName(session));
 assert.equal(financialEvolutionName("star_Comercial_Consultor"),false);
 assert.equal(financialEvolutionMessage(msg,"star_Comercial_Consultor"),null);
});
test("inbound Evolution message maps into existing financial inbox",()=>{
 const mapped=financialEvolutionMessage(msg,session);
 const parsed=parseInboxMessage(mapped,now);
 assert.equal(parsed?.chatId,"5511999990000@c.us");
 assert.equal(parsed?.phone,"+5511999990000");
 assert.equal(parsed?.body,"Olá");
 assert.equal(parsed?.direction,"inbound");
});
test("groups and malformed identifiers excluded; LID not inferred as telephone",()=>{
 assert.equal(financialEvolutionMessage({...msg,key:{...msg.key,remoteJid:"123@g.us"}},session),null);
 const lid=financialEvolutionMessage({...msg,key:{...msg.key,remoteJid:"123456789@lid"}},session);
 assert.equal(parseInboxMessage(lid,now)?.phone,null);
 const mapped=financialEvolutionMessage({...msg,key:{...msg.key,remoteJid:"123456789@lid",remoteJidAlt:"5511999990000@s.whatsapp.net"}},session);
 assert.equal(parseInboxMessage(mapped,now)?.phone,"+5511999990000");
});
test("outbound messages and acknowledgments share the same provider id",()=>{
 const outbound={...msg,key:{...msg.key,fromMe:true},status:"SERVER_ACK"};
 const parsed=parseInboxMessage(financialEvolutionMessage(outbound,session),now);
 const receipt=parseInboxAck(financialEvolutionAck({...outbound,status:"READ"},session));
 assert.equal(parsed?.direction,"outbound");
 assert.equal(parsed?.displayName,null);
 assert.equal(parsed?.providerId,receipt?.providerId);
 assert.equal(receipt?.ack,3);
});
test("nested Evolution history records extracted",()=>{
 assert.deepEqual(evolutionRecords({messages:{records:[msg]}}),[msg]);
});
