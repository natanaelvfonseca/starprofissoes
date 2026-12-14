import test from "node:test";
import assert from "node:assert/strict";
import {isSdrChannelName,isSdrConnectionAction} from "../src/lib/sdr-channel.ts";
const unit="11111111-1111-4111-8111-111111111111";
const name="star_sdr_"+unit.replace(/-/g,"")+"_abcdef0123456789";
test("SDR só admite instância dedicada à unidade exata",()=>{
 assert.equal(isSdrChannelName(name,unit),true);
 assert.equal(isSdrChannelName(name,"22222222-2222-4222-8222-222222222222"),false);
 assert.equal(isSdrChannelName("star_fin_11111111_abcdef0123456789",unit),false);
 assert.equal(isSdrChannelName(name+"/logout",unit),false);
 assert.equal(isSdrChannelName(null,unit),false);
});
test("ações do canal não incluem envio nem configuração de webhook",()=>{
 for(const action of ["start","stop"])assert.equal(isSdrConnectionAction(action),true);
 for(const action of ["send","webhook","enableInbound","delete",null])assert.equal(isSdrConnectionAction(action),false);
});
