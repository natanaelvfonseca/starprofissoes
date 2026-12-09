import test from "node:test";
import assert from "node:assert/strict";
import { deriveCollectionExternalKey, normalizeCollectionStatus } from "../src/lib/star-collection-identity.ts";

test("não confunde NÃO PAGO com PAGO",()=>{
  for(const status of ["Não pago","nao_pago","PENDENTE","Em aberto","Atrasado","Vencida","Pagamento parcial"]){
    assert.equal(normalizeCollectionStatus(status),"open",status);
  }
  for(const status of ["Pago","Quitado","LIQUIDADO","Recebido"]){
    assert.equal(normalizeCollectionStatus(status),"paid",status);
  }
  for(const status of ["","Verificar","Em análise","PIX enviado"]){
    assert.equal(normalizeCollectionStatus(status),"unverified",status);
  }
});
test("títulos contestados e cancelados não entram em cobrança automática",()=>{
  assert.equal(normalizeCollectionStatus("Cancelado"),"cancelled");
  assert.equal(normalizeCollectionStatus("Contestado"),"disputed");
});
const base={contract:"2026-001",installment:"03",document:"12345678909",student:"Aluno Teste",
  due:"2026-10-10",original:200,course:"Máquinas Pesadas",className:"Turma 01"};
test("parcela com contrato e número mantém ID ao mudar saldo, vencimento e valor",()=>{
  const stable=deriveCollectionExternalKey(base);
  assert.equal(deriveCollectionExternalKey({...base,original:250,due:"2026-11-10"}),stable);
  assert.notEqual(deriveCollectionExternalKey({...base,installment:"04"}),stable);
  assert.notEqual(deriveCollectionExternalKey({...base,contract:"2026-002"}),stable);
});
test("sem identificador de parcela, evita juntar vencimentos distintos",()=>{
  const weak={...base,contract:"",installment:""};
  assert.notEqual(deriveCollectionExternalKey({...weak,due:"2026-10-10"}),
    deriveCollectionExternalKey({...weak,due:"2026-11-10"}));
});
