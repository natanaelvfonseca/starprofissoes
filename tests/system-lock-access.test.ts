import test from "node:test";
import assert from "node:assert/strict";
import {canManageSystemLock,type UserRole} from "../src/lib/auth-types.ts";
test("somente a conta DEV proprietária é exceção ao bloqueio",()=>{
 const roles:UserRole[]=["DEV","CEO","CVO","DIRETOR","GERENTE","MARKETING","CONSULTOR"];
 for(const role of roles){
  assert.equal(canManageSystemLock({role,email:"natanaelfonseca@gmail.com"}),role==="DEV");
  assert.equal(canManageSystemLock({role,email:"other@example.invalid"}),false);
 }
 assert.equal(canManageSystemLock(null),false);
 assert.equal(canManageSystemLock({role:"DEV",email:" NATANAELFONSECA@gmail.com "}),true);
 assert.equal(canManageSystemLock({role:"DEV",email:"natanaelfonseca@gmail.com.example.invalid"}),false);
});
import {resolveUnitLock} from "../src/lib/unit-lock.ts";
const bh={id:"bh",name:"BH",slug:"bh"},tram={id:"tram",name:"Tramandaí",slug:"tram"};
test("restrição individual mantém BH bloqueada e Tramandaí liberada",()=>{
 const base={globalLocked:false,lockedUnitIds:["bh"],primaryUnitId:"tram",activeUnitId:"bh",units:[bh,tram],owner:false};
 const allowed=resolveUnitLock(base);
 assert.equal(allowed.systemLocked,false);assert.deepEqual(allowed.units,[tram]);assert.equal(allowed.activeUnit?.id,"tram");
 assert.equal(resolveUnitLock({...base,primaryUnitId:"bh"}).systemLocked,true);
 assert.equal(resolveUnitLock({...base,globalLocked:true}).systemLocked,true);
 const owner=resolveUnitLock({...base,primaryUnitId:"bh",owner:true});
 assert.equal(owner.activeUnit?.id,"bh");assert.deepEqual(owner.units,[bh,tram]);assert.equal(owner.systemLocked,true);
});
