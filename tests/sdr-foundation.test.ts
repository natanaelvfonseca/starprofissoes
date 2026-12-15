import test from "node:test";
import assert from "node:assert/strict";
import {canAccessSdr,canonicalSdrPhone,prepareSdrRows,classifySdrMatch} from "../src/lib/sdr.ts";
import {parseDelimited} from "../src/lib/sdr-csv.ts";
test("SDR permite somente DEV, CEO, Diretor, Marketing e Gerente",()=>{
 for(const role of ["DEV","CEO","DIRETOR","MARKETING","GERENTE"] as const)assert.equal(canAccessSdr(role),true);
 for(const role of ["CONSULTOR","CVO"] as const)assert.equal(canAccessSdr(role),false);
});
test("normaliza telefone brasileiro sem adivinhar dígitos",()=>{
 assert.equal(canonicalSdrPhone("(12) 99999-1234"),"5512999991234");
 assert.equal(canonicalSdrPhone("+55 12 99999-1234"),"5512999991234");
 assert.equal(canonicalSdrPhone("1234"),null);
 assert.equal(canonicalSdrPhone("1.2e9"),null);
});
test("importa únicos e contabiliza linhas inválidas",()=>{
 const x=prepareSdrRows([{fullName:"A",phone:"12999991234",observations:""},{fullName:"B",phone:"+55 12 99999-1234",observations:""},{fullName:"C",phone:"x",observations:""}]);
 assert.equal(x.contacts.length,1);assert.equal(x.invalid,1);assert.equal(x.duplicates,1);
});
test("classificação não autoriza disparos nem altera cadastro",()=>{
 assert.equal(classifySdrMatch([]).state,"review");
 assert.equal(classifySdrMatch([{id:"x",stage:"Novo lead",assigned:false}]).reason,"existing");
 assert.equal(classifySdrMatch([{id:"x",stage:"Matriculado",assigned:false}]).state,"excluded");
 assert.equal(classifySdrMatch([{id:"x",stage:"Em contato",assigned:true}]).reason,"assigned");
 assert.equal(classifySdrMatch([{id:"x",stage:"Novo lead",assigned:false},{id:"y",stage:"Novo lead",assigned:false}]).reason,"ambiguous");
});
test("CSV reconhece aspas, separadores e BOM",()=>{
 const p=parseDelimited('\uFEFFNome;Telefone;Obs\r\n"A; B";12999991234;"linha 1\nlinha 2"');
 assert.deepEqual(p.headers,["Nome","Telefone","Obs"]);assert.equal(p.rows[0][0],"A; B");assert.equal(p.rows[0][2],"linha 1\nlinha 2");
 assert.throws(()=>parseDelimited('Nome;Telefone\n"A;12'),/aspas/);
});

test("reimporta telefone exportado pelo próprio CRM com proteção de fórmula",()=>{
 assert.equal(canonicalSdrPhone("'+55 12 99999-1234"),"5512999991234");
 assert.equal(canonicalSdrPhone("'=SUM(1+2)"),null);
 const p=parseDelimited("Nome completo;Telefone\nContato QA;'+5512999991234");
 assert.equal(prepareSdrRows([{fullName:p.rows[0][0],phone:p.rows[0][1],observations:""}]).contacts.length,1);
});
