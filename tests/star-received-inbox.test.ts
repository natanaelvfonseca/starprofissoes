import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {parseInboxMessage,parseInboxAck,verifyInboxSignature} from "../src/lib/star-received-inbox.ts";
const now=Date.now();
const session="star_12345678_1234567890abcdef";
const payload={id:"false_5511999999999@c.us_test",from:"5511999999999@c.us",fromMe:false,body:"Olá",timestamp:Math.floor(now/1000),hasMedia:false};
test("incoming direct messages are captured without a debt association",()=>{
 assert.equal(parseInboxMessage({event:"message",session,payload},now)?.body,"Olá");
 assert.equal(parseInboxMessage({event:"message",session,payload:{...payload,from:"12345@lid",id:"false_12345@lid_X"}},now)?.chatId,"12345@lid");
 for(const p of [{...payload,fromMe:true},{...payload,from:"12345@g.us"},{...payload,id:"forged"},{...payload,timestamp:1}])assert.equal(parseInboxMessage({event:"message",session,payload:p},now),null);
});
test("webhook must have valid HMAC",()=>{
 const raw=Buffer.from("test"),key="test-only";const sig=createHmac("sha512",key).update(raw).digest("hex");
 assert.equal(verifyInboxSignature(raw,sig,"sha512",key),true);
 assert.equal(verifyInboxSignature(Buffer.from("changed"),sig,"sha512",key),false);
 assert.equal(verifyInboxSignature(raw,sig,"sha256",key),false);
});
test("Growup identity extraction uses alternate JID and pushName, not LID digits",()=>{
 const lid="12345678901234@lid";
 const m=parseInboxMessage({event:"message",session,payload:{...payload,from:lid,id:"false_"+lid+"_x",_data:{pushName:"Pessoa Teste",key:{remoteJidAlt:"5511999999999@s.whatsapp.net"}}}},now);
 assert.equal(m?.phone,"+5511999999999");
 assert.equal(m?.displayName,"Pessoa Teste");
 const noAlt=parseInboxMessage({event:"message",session,payload:{...payload,from:lid,id:"false_"+lid+"_x",_data:{pushName:"Contato 12345678901234",key:{remoteJidAlt:lid}}}},now);
 assert.equal(noAlt?.phone,null);
 assert.equal(noAlt?.displayName,null);
});
test("outbound message.any from NOWEB uses recipient encoded in id, not operator",()=>{
 const p={...payload,fromMe:true,id:"true_5511999999999@c.us_sent",from:"5545999999999@c.us",_data:{pushName:"Operador"},ack:2};
 const m=parseInboxMessage({event:"message.any",session,payload:p},now);
 assert.equal(m?.chatId,"5511999999999@c.us");assert.equal(m?.direction,"outbound");assert.equal(m?.phone,"+5511999999999");assert.equal(m?.displayName,null);assert.equal(m?.ack,2);
 assert.equal(parseInboxMessage({event:"message.any",session,payload:{...p,to:"5511888888888@c.us"}},now),null);
 assert.equal(parseInboxMessage({event:"message.any",session,payload:{...p,id:"true_12345@g.us_x"}},now),null);
 assert.equal(parseInboxMessage({event:"message.any",session,payload},now)?.direction,"inbound");
});

test("receipt only updates a direct outbound message and a supported ack",()=>{
 const p={id:"true_5511999999999@c.us_x",ack:3};
 assert.deepEqual(parseInboxAck({event:"message.ack",session,payload:p}),{providerId:p.id,ack:3});
 for(const bad of [{...p,ack:99},{...p,id:"false_5511999999999@c.us_x"},{...p,id:"true_12345@g.us_x"}])assert.equal(parseInboxAck({event:"message.ack",session,payload:bad}),null);
});
