import test from "node:test";
import assert from "node:assert/strict";
import {parseSdrInbound} from "../src/lib/sdr-inbound.ts";
const now=Date.UTC(2026,11,14,12),instance="star_sdr_test";
function payload(text="Olá, qual o valor?",jid="5511999991234@s.whatsapp.net",fromMe=false){
 return {event:"MESSAGES_UPSERT",instance,data:{key:{id:"test-123",remoteJid:jid,fromMe},message:{conversation:text},messageTimestamp:now/1000}};
}
test("normaliza texto recebido e telefone sem inferir identidade",()=>{
 const r=parseSdrInbound(payload(),now);
 assert.equal(r?.phone,"5511999991234");assert.equal(r?.text,"Olá, qual o valor?");assert.equal(r?.id,"test-123");assert.equal(r?.optOut,false);
});
test("rejeita grupos, LID, mensagem própria, evento alheio e histórico antigo",()=>{
 for(const jid of ["5511999991234@lid","123@g.us","status@broadcast"])assert.equal(parseSdrInbound(payload("oi",jid),now),null);
 assert.equal(parseSdrInbound(payload("oi","5511999991234@s.whatsapp.net",true),now),null);
 assert.equal(parseSdrInbound({...payload(),event:"SEND_MESSAGE"},now),null);
 assert.equal(parseSdrInbound(payload(),now+8*86400000),null);
});
test("reconhece opt-out determinístico e texto estendido",()=>{
 assert.equal(parseSdrInbound(payload("Não quero receber mais mensagens"),now)?.optOut,true);
 const p=payload();assert.equal(parseSdrInbound({...p,data:{...p.data,message:{extendedTextMessage:{text:"Tenho interesse"}}}},now)?.text,"Tenho interesse");
});

test("reconhece PN explícito do provedor em LID e celular brasileiro histórico",()=>{
 const original=payload("Olá! Sim","123456789012345@lid");
 const alternate={...original,data:{...original.data,key:{...original.data.key,remoteJidAlt:"551199991234@s.whatsapp.net"}}};
 assert.equal(parseSdrInbound(alternate,now)?.phone,"5511999991234");
 assert.equal(parseSdrInbound(alternate,now)?.remoteJid,"123456789012345@lid");
 assert.equal(parseSdrInbound(payload("Sim","551199991234@s.whatsapp.net"),now)?.phone,"5511999991234");
 assert.equal(parseSdrInbound(payload("Sim","551133331234@s.whatsapp.net"),now)?.phone,"551133331234");
 const altFull={...original,data:{...original.data,key:{...original.data.key,remoteJidAlt:"5511999991234@s.whatsapp.net"}}};
 assert.equal(parseSdrInbound(altFull,now)?.phone,"5511999991234");
 assert.equal(parseSdrInbound({...alternate,data:{...alternate.data,key:{...alternate.data.key,remoteJid:"123@g.us"}}},now),null);
 assert.equal(parseSdrInbound({...alternate,data:{...alternate.data,key:{...alternate.data.key,remoteJidAlt:"12345678901234@lid"}}},now),null);
 const conflict={...alternate,data:{...alternate.data,key:{...alternate.data.key,remoteJid:"5511999999999@s.whatsapp.net"}}};
 assert.equal(parseSdrInbound(conflict,now),null);
 const own={...alternate,data:{...alternate.data,key:{...alternate.data.key,fromMe:true}}};
 assert.equal(parseSdrInbound(own,now),null);
});
