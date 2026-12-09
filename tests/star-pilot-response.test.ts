import test from "node:test";
import assert from "node:assert/strict";
import {pilotResponse,type PilotMessage} from "../src/lib/star-pilot-response.ts";
const now=Date.now();
const msg=(body:string,direction="inbound",provider_id="reply",has_media=false):PilotMessage=>({id:provider_id,body,direction,provider_id,has_media,message_at:new Date(now-60000).toISOString()});
const initial=msg("Hola","outbound","first");
test("one neutral response only to existing pilot reply",()=>{
 const r=pilotResponse([initial,msg("Sí, decime")],"first","es",now);
 assert.equal(r?.route,"reply");assert.match(r?.body??"",/asistente virtual/);
 assert.equal(pilotResponse([initial],"first","es",now),null);
 assert.equal(pilotResponse([initial,msg("Sí"),msg("Hola","outbound","human")],"first","es",now),null);
});
test("refusal, dispute, wrong number or payment claims stop; media is reviewed",()=>{
 for(const body of ["no me escriban","ya pagué","no soy yo","no me interesa","no debo","no quiero recibir"])assert.equal(pilotResponse([initial,msg(body)],"first","es",now)?.route,"stop");
 assert.equal(pilotResponse([initial,msg("foto","inbound","reply",true)],"first","es",now)?.route,"review");
});
