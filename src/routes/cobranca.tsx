import {PortfolioWorkspace} from "@/components/star/FinancialWorkspace";
import * as React from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertCircle, ArrowRight, CalendarClock, CheckCircle2, CircleDollarSign, FileSpreadsheet, Filter, RefreshCw, Search, UploadCloud, Users, Wallet } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { canViewFinancial, canImportCollections } from "@/lib/auth-types";
import { CommunicationQueue } from "@/components/star/CommunicationQueue";
import { CollectionActionsPanel } from "@/components/star/CollectionActionsPanel";
import { formatDebtMoney, type DebtCurrency } from "@/lib/star-money";
type Financial={ overdueCount:number; overdueAmount:number; recoveredAmount:number; promisesToday:number;importedRows:number;unverifiedCount:number;
 undatedCount:number; activeCount:number; reportedBRL:number; reportedARS:number; amountToReview:number;currencyToReview:number;};
type Title={id:string;student_name:string;responsible_name:string|null;phone:string|null;course_name:string|null;class_name:string|null;
 due_date:string|null;open_amount:number|null;currency_code:DebtCurrency;amount_original:string;status:string;overdue_days:number|null;source:string};
type Pagination={page:number;pageSize:number;total:number;pages:number};
type Import={source:string;source_reference:string|null;total_rows:number;imported_rows:number;skipped_rows:number;created_at:string};
export const Route=createFileRoute("/cobranca")({head:()=>({meta:[{title:"Carteira de Cobrança · Star Profissões"}]}),component:CollectionPage});
function CollectionPage(){
 const {session}=useAuth();const unitId=session?.activeUnit?.id??"";
 const allowed=!!session&&canViewFinancial(session.user.role);
 const canImport=!!session&&canImportCollections(session.user.role);
 const [data,setData]=React.useState<{summary:Financial;titles:Title[];imports:Import[];pagination:Pagination}|null>(null);
 const [selected,setSelected]=React.useState<Title|null>(null);
 const [search,setSearch]=React.useState(""); const [debouncedSearch,setDebouncedSearch]=React.useState("");
 const [onlyOverdue,setOnlyOverdue]=React.useState(false);
 const [currencyFilter,setCurrencyFilter]=React.useState<""|DebtCurrency>("");
 const [page,setPage]=React.useState(1);
 React.useEffect(()=>{const timer=window.setTimeout(()=>setDebouncedSearch(search.trim()),350);return()=>window.clearTimeout(timer);},[search]);
 const [busy,setBusy]=React.useState(false);const [sending,setSending]=React.useState(false);
 const [error,setError]=React.useState("");const [notice,setNotice]=React.useState("");const [counter,setCounter]=React.useState(0);
 React.useEffect(()=>{
  if(!unitId||!allowed)return;const controller=new AbortController();
  const load=async()=>{setBusy(true);try{
   const parameters=new URLSearchParams({unitId,search:debouncedSearch,overdueOnly:onlyOverdue?"1":"0",currency:currencyFilter,page:String(page)});
   const res=await fetch(`/api/star/collections?${parameters.toString()}`,{signal:controller.signal,credentials:"same-origin",cache:"no-store"});
   if(!res.ok)throw new Error("Falha ao consultar a carteira.");
   const value=await res.json();if(!controller.signal.aborted){setData(value);setError("");}
  }catch(err){if(!controller.signal.aborted)setError(err instanceof Error?err.message:"Erro na consulta.");}
  finally{if(!controller.signal.aborted)setBusy(false);}};
  void load();return()=>controller.abort();
 },[unitId,allowed,counter,debouncedSearch,onlyOverdue,currencyFilter,page]);
 const onFile=async(e:React.ChangeEvent<HTMLInputElement>)=>{
  const file=e.target.files?.[0];e.target.value="";if(!file||!canImport)return;
  if(file.size>4_000_000){setError("A planilha deve ter no máximo 4 MB.");return;}
  if(!/\.csv$/i.test(file.name)){setError("Exporte a planilha do Google como arquivo .CSV.");return;}
  setSending(true);setNotice("");setError("");
  try{
   const csv=await file.text();
   const res=await fetch("/api/star/collections",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"import_csv",unitId,csv})});
   const value=await res.json().catch(()=>({}));
   if(!res.ok)throw new Error(value.error??"Importação falhou.");
   setNotice(`Importação concluída: ${value.result.applied} contatos; ${value.result.amountToReview??0} valores para conferir; ${value.result.invalid??0} linhas inválidas.`);
   setCounter(x=>x+1);
  }catch(err){setError(err instanceof Error?err.message:"Falha ao importar.");}
  finally{setSending(false);}
 };
 const rows=data?.titles??[];
 if(!allowed)return <div className="rounded-2xl bg-white p-10 text-slate-600">Acesso restrito à direção e equipe autorizada.</div>;
 return <div className="mx-auto max-w-[1630px] space-y-5 pb-10">
  <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-[#16006C]">Financeiro da Star</p><h1 className="mt-1 text-[28px] font-extrabold text-[#1B1D24]">Carteira de Cobrança</h1><p className="text-sm text-slate-500">Carteira de contatos com valores em reais e pesos argentinos, sem exigir data de vencimento.</p></div>
  <div className="flex gap-2"><button onClick={()=>setCounter(v=>v+1)} disabled={busy} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 hover:border-orange-300"><RefreshCw className={`h-4 w-4 ${busy?"animate-spin":""}`}/> Atualizar</button>
   {canImport?<label className="flex cursor-pointer items-center gap-2 rounded-xl bg-[#16006C] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#281080]"><UploadCloud className="h-4 w-4"/>{sending?"Importando...":"Importar planilha CSV"}<input className="sr-only" type="file" accept=".csv,text/csv" disabled={sending} onChange={onFile}/></label>:null}</div></header>
  {error?<div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertCircle className="h-4 w-4"/>{error}</div>:null}
  {notice?<div role="status" className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800"><CheckCircle2 className="h-4 w-4"/>{notice}</div>:null}
  {data?.summary.importedRows===0?<div className="flex flex-col items-start gap-3 rounded-[20px] border border-dashed border-orange-200 bg-[#FFF9E6] p-6"><FileSpreadsheet className="h-7 w-7 text-[#16006C]"/><h2 className="text-lg font-bold text-[#24252D]">Comece importando a carteira do Google Sheets</h2><p className="max-w-2xl text-sm text-slate-600">Conecte a planilha na tela de Conexões. O CRM importa todos os contatos com nome, inclusive registros que precisam de conferência do valor. A falta de vencimento não exclui ninguém da carteira.</p><p className="text-xs text-orange-800">Para esta planilha: NOME, TELEFONE, CURSO e DEVE. Sem vencimento, a pessoa pode ser acompanhada, mas não recebe dias de atraso inventados.</p></div>:null}
  {(Number(data?.summary.amountToReview??0)>0||Number(data?.summary.currencyToReview??0)>0)?<div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
    <strong>Conferência de valores:</strong> {data?.summary.amountToReview??0} contato(s) com valor não interpretado como número e {data?.summary.currencyToReview??0} com moeda não identificada. Permanecem disponíveis para acompanhamento sem inventar valores.
  </div>:null}
  <p className="text-xs text-slate-500">Moeda inferida da coluna <strong>ARGENTINO</strong>: SIM = ARS, NÃO = BRL. A coluna MOEDA, quando preenchida, tem prioridade. Sem conversão cambial.</p>
  <CommunicationQueue unitId={unitId} canPrepare={canImport} revision={counter}/>
  <section className="overflow-hidden rounded-[20px] border border-slate-200 bg-white">
   <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div><h2 className="text-lg font-bold text-[#22242A]">Carteira de alunos</h2><p className="text-xs text-slate-500">Contatos da aba selecionada no Google Sheets; valores não conciliados com pagamentos</p></div><div className="flex flex-wrap gap-2">
    <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2"><Search className="h-4 w-4 text-slate-400"/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder="Buscar aluno ou curso" className="w-44 bg-transparent text-sm outline-none sm:w-56"/></label>
    <select aria-label="Filtrar moeda" value={currencyFilter} onChange={e=>{setCurrencyFilter(e.target.value as typeof currencyFilter);setPage(1)}} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600">
     <option value="">Todas as moedas</option><option value="BRL">BRL · Reais</option><option value="ARS">ARS · Pesos argentinos</option><option value="UNKNOWN">Moeda a confirmar</option>
    </select>
    <button type="button" onClick={()=>{setOnlyOverdue(v=>!v);setPage(1)}} className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold ${onlyOverdue?"border-orange-200 bg-orange-50 text-[#E45D00]":"border-slate-200 text-slate-600"}`}><Filter className="h-3.5 w-3.5"/>{onlyOverdue?"Só vencidos":"Todos"}</button></div></div>
   <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-[#F8F9FB] text-xs text-slate-500"><tr><th className="p-4">Aluno</th><th className="p-4">Curso / turma</th><th className="p-4">Vencimento</th><th className="p-4">Valor / moeda</th><th className="p-4">Status</th><th className="p-4">Ações</th></tr></thead>
    <tbody>{rows.map(t=><tr key={t.id} className="border-t border-slate-100 hover:bg-orange-50/30"><td className="p-4"><p className="font-semibold text-[#24252D]">{t.student_name}</p>{t.responsible_name?<p className="text-xs text-slate-400">Resp.: {t.responsible_name}</p>:null}</td><td className="p-4"><p>{t.course_name??"Não informado"}</p><p className="text-xs text-slate-400">{t.class_name??""}</p></td><td className="p-4">{t.due_date?new Date(t.due_date+"T12:00:00Z").toLocaleDateString("pt-BR"):"Não informado"}<p className={`text-xs ${t.overdue_days!=null&&t.overdue_days>0?"text-red-600":"text-slate-400"}`}>{t.overdue_days!=null&&t.overdue_days>0?`${t.overdue_days} dias de atraso`:t.due_date?"":"Sem vencimento informado"}</p></td><td className="p-4 font-semibold"><p>{formatDebtMoney(t.open_amount,t.currency_code)}</p>
      {t.open_amount==null&&t.amount_original?<p className="mt-1 max-w-[210px] break-words text-xs font-normal text-amber-700">Planilha: {t.amount_original}</p>:null}</td><td className="p-4"><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${t.status==="paid"?"bg-emerald-100 text-emerald-700":t.status==="open"?"bg-orange-100 text-orange-800":"bg-slate-100 text-slate-600"}`}>{t.status==="paid"?"Pago (informado)":t.status==="open"?"Pendente de contato":t.status==="cancelled"?"Cancelado":t.status==="disputed"?"Contestado":"A conferir"}</span></td><td className="p-4"><button type="button" onClick={()=>setSelected(t)} className="rounded-lg border border-orange-200 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-50">Abrir dossiê</button></td></tr>)}</tbody></table></div>
   {rows.length===0?<div className="py-12 text-center text-sm text-slate-400">Nenhum título encontrado para este filtro.</div>:null}
   <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs text-slate-600">
     <span>{data?.pagination?.total??0} resultado(s) · Página {data?.pagination?.page??1} de {Math.max(1,data?.pagination?.pages??1)}</span>
     <div className="flex items-center gap-2">
       <button type="button" disabled={page<=1||busy} onClick={()=>setPage(p=>Math.max(1,p-1))} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold disabled:opacity-40">Anterior</button>
       <button type="button" disabled={busy||page>=(data?.pagination?.pages??0)} onClick={()=>setPage(p=>p+1)} className="rounded-lg border border-slate-200 px-3 py-2 font-semibold disabled:opacity-40">Próxima</button>
     </div>
   </div>
  </section>
  <details className="rounded-xl border bg-white p-3"><summary className="cursor-pointer text-sm font-bold">Histórico e etapas da carteira</summary><div className="mt-3"><PortfolioWorkspace key={unitId} unitId={unitId}/></div></details>
  <CollectionActionsPanel title={selected} unitId={unitId} onClose={()=>setSelected(null)}/>
  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><p>Pagamentos da planilha não são validados automaticamente. Confirme antes de registrar recuperação.</p><Link to="/financeiro" className="flex items-center gap-1 font-semibold text-[#16006C]">Dashboard financeiro <ArrowRight className="h-3.5 w-3.5"/></Link></div>
 </div>;
}
