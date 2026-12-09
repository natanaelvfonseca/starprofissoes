import test from "node:test";
import assert from "node:assert/strict";
import { LIVE_FINANCIAL_INSTALLMENTS,FINANCIAL_TODAY_SQL } from "../src/lib/financial-due-sql.ts";
test("situação e atraso são derivados diariamente do vencimento, no fuso brasileiro",()=>{
 assert.match(FINANCIAL_TODAY_SQL,/America\/Sao_Paulo/);
 assert.match(LIVE_FINANCIAL_INSTALLMENTS,/greatest\(0,.*-r\.due_date\)/);
 assert.match(LIVE_FINANCIAL_INSTALLMENTS,/r\.due_date<.*then 'overdue'/);
 assert.match(LIVE_FINANCIAL_INSTALLMENTS,/r\.due_date=.*then 'due_today' else 'upcoming'/);
 assert.match(LIVE_FINANCIAL_INSTALLMENTS,/signed_days/);
});
test("títulos não retornados permanecem excluídos",()=>{
 assert.match(LIVE_FINANCIAL_INSTALLMENTS,/r\.not_returned_at is not null or r\.status='not_returned' then 'not_returned'/);
});
