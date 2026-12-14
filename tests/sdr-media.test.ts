import test from "node:test";
import assert from "node:assert/strict";
import {mediaFormat,validMediaSignature} from "../src/lib/sdr-media.ts";
import {parseSdrInbound} from "../src/lib/sdr-inbound.ts";
test("reconhece formatos permitidos e rejeita executáveis",()=>{
 assert.equal(mediaFormat("audio","audio/ogg; codecs=opus")?.extension,"ogg");
 assert.equal(mediaFormat("document","application/pdf")?.extension,"pdf");
 assert.equal(mediaFormat("document","application/zip"),null);
 assert.equal(mediaFormat("video","video/mp4"),null);
 assert.equal(validMediaSignature(Buffer.from("%PDF-1.7"),"pdf"),true);
 assert.equal(validMediaSignature(Buffer.from("MZ"),"pdf"),false);
 assert.equal(validMediaSignature(Buffer.from("OggS"),"ogg"),true);
});
test("webhook preserva apenas metadados de mídia e legenda",()=>{
 const now=Date.now(),p={event:"messages.upsert",instance:"star_sdr_test",data:{key:{id:"media-1",remoteJid:"5511999991234@s.whatsapp.net",fromMe:false},message:{imageMessage:{mimetype:"image/jpeg",caption:"Qual o valor?",fileLength:500,url:"https://untrusted.invalid",mediaKey:"secret"}},messageTimestamp:now/1000}};
 const r=parseSdrInbound(p,now);
 assert.equal(r?.mediaType,"image");assert.equal(r?.text,"Qual o valor?");assert.equal(r?.bytes,500);assert.equal(r?.mime,"image/jpeg");
 assert.ok(!JSON.stringify(r).includes("untrusted"));assert.ok(!JSON.stringify(r).includes("secret"));
 assert.equal(parseSdrInbound({...p,data:{...p.data,key:{...p.data.key,fromMe:true}}},now),null);
});

test("documento PDF com legenda encapsulada é reconhecido",()=>{
 const now=Date.now(),p={event:"messages.upsert",instance:"star_sdr_test",data:{key:{id:"media-2",remoteJid:"5511999991234@s.whatsapp.net",fromMe:false},message:{documentWithCaptionMessage:{message:{documentMessage:{mimetype:"application/pdf",caption:"Veja o curso"}}}},messageTimestamp:now/1000}};
 assert.equal(parseSdrInbound(p,now)?.mediaType,"document");
 assert.equal(parseSdrInbound(p,now)?.text,"Veja o curso");
});
