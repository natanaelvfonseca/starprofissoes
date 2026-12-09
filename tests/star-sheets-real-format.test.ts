import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv, prepareCollectionImport, currencyForDebtRow } from "../src/lib/star-sheet-import.ts";
import { formatDebtMoney } from "../src/lib/star-money.ts";

const sample = [
 '"NOME","TELEFONE","ARGENTINO","DEVE ","CURSO","DATA DE VENCIMENTO","LIBERADO",""',
 '"Aluno Exemplo","(12) 99999-9999","SIM","R$ 400,00","MP 5 SALTOS","","",""',
 '"Outra Pessoa","12 98888-8888","NÃO","R$ 1.234,56","MP EAD","","⭐️",""',
 '"Valor complexo","12 97777-7777","NÃO","R$ 100,00 + valor adicional","MP EAD","","",""',
 '"Moeda indefinida","12 96666-6666","VAZIO","$ 700","MP EAD","","",""',
].join("\n");

test("planilha Star preserva cabeçalhos e remove só coluna final inteiramente vazia", () => {
 const rows=parseCsv(sample);
 assert.equal(rows.length,4);
 assert.equal(rows[0].deve,"R$ 400,00");
 assert.equal(rows[0].data_de_vencimento,"");
 assert.equal(rows[0].curso,"MP 5 SALTOS");
 assert.equal(Object.keys(rows[0]).length,7);
});

test("todos os 4 contatos são importados mesmo sem vencimento e com valor textual",()=>{
 const preview=prepareCollectionImport(sample,"google_sheets","sheet-test-123!A1:H10000");
 assert.equal(preview.total,4);
 assert.equal(preview.applied,4);
 assert.equal(preview.ignored,0);
 assert.equal(preview.invalid,0);
 assert.equal(preview.amountToReview,1);
 assert.equal(preview.currencyToReview,1);
 const entries=preview.parsed.filter((p):p is NonNullable<typeof p>=>!!p);
 assert.equal(entries[0].open,400);
 assert.equal(entries[1].open,1234.56);
 assert.equal(entries[2].open,null);
 assert.equal(entries[2].rawDebt,"R$ 100,00 + valor adicional");
 assert.ok(entries.every(p=>p.status==="open"&&p.due===null));
 assert.equal(entries[0].phone,"12999999999");
 assert.deepEqual(entries.map(p=>p.currency),["BRL","BRL","BRL","UNKNOWN"]);
});

test("a nacionalidade não determina a moeda na Star",()=>{
 const rows=parseCsv(sample);
 assert.equal(currencyForDebtRow(rows[0],true),"BRL");
 assert.equal(currencyForDebtRow(rows[1],true),"BRL");
 assert.equal(currencyForDebtRow(rows[3],true),"UNKNOWN");
 assert.equal(currencyForDebtRow({...rows[0],moeda:"BRL"},true),"BRL");
});

test("a mudança em DEVE não duplica a identidade do contato",()=>{
 const before=prepareCollectionImport(sample,"google_sheets","sheet-test-123!A1:H10000");
 const after=prepareCollectionImport(sample.replace("R$ 400,00","R$ 300,00"),"google_sheets","sheet-test-123!A1:H10000");
 assert.equal(before.parsed[0]?.externalKey,after.parsed[0]?.externalKey);
 assert.equal(after.parsed[0]?.open,300);
});

test("não junta duas cobranças da mesma pessoa e curso sem id de parcela",()=>{
 const double=sample+"\n"+'"Aluno Exemplo","(12) 99999-9999","SIM","R$ 150,00","MP 5 SALTOS","","",""';
 assert.throws(()=>prepareCollectionImport(double,"google_sheets","sheet-test-123!A1:H10000"),/identificação repetida/);
});

test("CSV genérico ainda exige vencimento real",()=>{
 const generic='"ALUNO","VALOR","VENCIMENTO"\n"Pessoa teste","R$ 100,00",""';
 assert.throws(()=>prepareCollectionImport(generic,"csv",null),/Nenhum registro válido/);
});

test("formatação separa pesos argentinos e reais e não inventa montantes",()=>{
 assert.equal(formatDebtMoney(1234.5,"BRL"),"R$ 1.234,50");
 assert.equal(formatDebtMoney(1234.5,"ARS"),"ARS 1.234,50");
 assert.equal(formatDebtMoney(null,"ARS"),"Valor a confirmar");
 assert.match(formatDebtMoney(1234.5,"UNKNOWN"),/moeda a confirmar/);
});

test("valores com moeda divergente são preservados para conferência",()=>{
 const sheet=[
  '"NOME","TELEFONE","ARGENTINO","DEVE ","CURSO","DATA DE VENCIMENTO"',
  '"Pessoa peso um","12000000001","SIM","150.000 PESOS","MP",""',
  '"Pessoa peso dois","12000000002","SIM","$ 25,000.00 PESOS","MP",""',
  '"Pessoa peso três","12000000003","VAZIO","20.000 PESOS","MP",""',
  '"Pessoa peso quatro","12000000004","SIM","15000 PESOS","MP",""',
 ].join("\n");
 const result=prepareCollectionImport(sheet,"google_sheets","sample-sheet!A1:G10000");
 assert.equal(result.total,4);
 assert.equal(result.applied,4);
 assert.equal(result.amountToReview,0);
 assert.equal(result.currencyToReview,4);
 assert.deepEqual(result.parsed.map(x=>x?.open),[150000,25000,20000,15000]);
 assert.ok(result.parsed.every(x=>x?.currency==="UNKNOWN"&&x.status==="open"&&x.due===null));
});

test("planilha brasileira sem coluna de nacionalidade usa BRL",()=>{ const r=prepareCollectionImport("NOME;TELEFONE;DEVE;CURSO\nAluno QA;47999990000;120,00;Curso QA","google_sheets","qa-sheet");assert.equal(r.parsed[0]?.currency,"BRL");assert.equal(r.parsed[0]?.open,120);assert.equal(r.currencyToReview,0);});
