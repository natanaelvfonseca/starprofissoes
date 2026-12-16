import test from "node:test";
import assert from "node:assert/strict";
import {sdrOperationInput,mayScheduleFollowup,nextOperationalState} from "../src/lib/sdr-operations.ts";
const id="11111111-1111-4111-8111-111111111111";
test("aprovação individual exige referência de permissão",()=>{
 assert.equal(sdrOperationInput.safeParse({action:"approve",campaignId:id,contactId:id,permissionRef:""}).success,false);
 assert.equal(sdrOperationInput.safeParse({action:"approve",campaignId:id,contactId:id,permissionRef:"registro confirmado de opt-in"}).success,true);
 assert.equal(sdrOperationInput.safeParse({action:"send",campaignId:id,contactId:id}).success,false);
});
test("retornos limitados pelo agente e apenas para atendimento em andamento",()=>{
 assert.equal(mayScheduleFollowup({outcome:"conversation",scheduled:1,max:2,hours:24}),true);
 assert.equal(mayScheduleFollowup({outcome:"conversation",scheduled:2,max:2,hours:24}),false);
 assert.equal(mayScheduleFollowup({outcome:"qualified",scheduled:0,max:2,hours:24}),false);
 assert.equal(mayScheduleFollowup({outcome:"closed",scheduled:0,max:2,hours:null}),true);
 assert.equal(mayScheduleFollowup({outcome:"contacted",scheduled:0,max:2,hours:169}),false);
 assert.equal(nextOperationalState("conversation",24),"followup");
 assert.equal(nextOperationalState("qualified",null),"qualified");
});

test("lote piloto valida limite e preserva confirmação de permissão",()=>{
 const input={action:"approveBatch",campaignId:id,requestId:id,permissionRef:"registro de autorização",permissionConfirmed:true};
 assert.equal(sdrOperationInput.safeParse({...input,limit:5}).success,true);
 for(const limit of [0,-1,1.5,2001])assert.equal(sdrOperationInput.safeParse({...input,limit}).success,false);
 assert.equal(sdrOperationInput.safeParse({...input,limit:5,permissionConfirmed:false}).success,false);
});
