import test from "node:test";
import assert from "node:assert/strict";
import {classRiskMatrix,positiveMedian,nearDue} from "../src/lib/financial-class-risk.ts";
const row=(name:string,overdue:number,today:number,next7:number,total=overdue+today+next7)=>({name,class_id:name,overdue,today,next7,total});
test("mediana positiva ignora zeros e reduz efeito de extremos",()=>{
 assert.equal(positiveMedian([0,0,10,20,1000000]),20);
 assert.equal(positiveMedian([0,10,30]),20);
 assert.equal(positiveMedian([0,0]),null);
});
test("classifica todas as turmas uma vez e preserva os valores",()=>{
 const rows=[row("A",100,0,100),row("B",100,0,0),row("C",0,50,50),row("D",10,0,0),row("E",0,0,0,400)];
 const m=classRiskMatrix(rows);
 assert.equal(m.overdueCut,100);assert.equal(m.preventionCut,100);
 assert.deepEqual(m.groups.critical.map(x=>x.name),["A"]);
 assert.deepEqual(m.groups.collection.map(x=>x.name),["B"]);
 assert.deepEqual(m.groups.prevention.map(x=>x.name),["C"]);
 assert.equal(m.groups.monitor.length,2);
 assert.equal(Object.values(m.groups).flat().length,rows.length);
 assert.equal(Object.values(m.groups).flat().reduce((s,c)=>s+c.total,0),rows.reduce((s,c)=>s+c.total,0));
 assert.equal(nearDue(m.prevention[0]),100);
});
test("carteira sem vencimento próximo não cria urgência de prevenção artificial",()=>{
 const m=classRiskMatrix([row("A",200,0,0),row("B",100,0,0)]);
 assert.equal(m.preventionCut,null);
 assert.equal(m.groups.critical.length+m.groups.prevention.length,0);
 assert.equal(m.prevention.length,0);
});
test("rankings preservam valores extremos e limitam a cinco",()=>{
 const m=classRiskMatrix(Array.from({length:20},(_,i)=>row(String(i),i*100,0,i===19?120000:i)));
 assert.equal(m.collection.length,5);assert.equal(m.collection[0].overdue,1900);
 assert.equal(m.prevention.length,5);assert.equal(nearDue(m.prevention[0]),120000);
});
