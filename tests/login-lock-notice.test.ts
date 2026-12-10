import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=(name:string)=>readFileSync(new URL("../src/"+name,import.meta.url),"utf8");
test("login consulta estado público sem credenciais e mantém o formulário administrativo",()=>{
 const login=read("routes/login.tsx");
 assert.match(login,/fetch\("\/api\/auth\/access-status"/);
 assert.match(login,/credentials: "omit", cache: "no-store"/);
 assert.match(login,/systemLocked === true/);
 assert.match(login,/Sistema temporariamente restrito/);
 assert.doesNotMatch(login,/bloqueado pela administração|Apenas o acesso administrativo/);
 assert.match(login,/onSubmit=\{handleSubmit\}/);
});
test("consulta pública retorna somente o estado, sem dados de usuários ou mutação",()=>{
 const route=read("routes/api/auth/access-status.ts");
 assert.match(route,/Response\.json\(\{ systemLocked \}/);
 assert.match(route,/no-store/);
 assert.doesNotMatch(route,/PATCH:|POST:|saveSystemLocked|updated_by|email/);
});
