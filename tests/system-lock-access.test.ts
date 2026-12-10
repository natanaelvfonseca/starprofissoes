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
