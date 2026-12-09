import {ReceivedInbox} from "@/components/star/ReceivedInbox";
import {languageLabel,type FinancialLanguage,type LanguageSource} from "@/lib/star-language";
import {dailyLabels,qualificationTemplate,type DailyCategory} from "@/lib/star-daily-portfolio";
import { stageLabels,stages,type Stage } from "@/lib/star-financial-qualification";
import { FinancialEmployee } from "@/components/star/FinancialEmployee";
import * as React from "react";
import { ArrowLeft, Clock3, FileText, MessageSquare, RefreshCw, Search, UserRound, Wallet } from "lucide-react";
import { formatDebtMoney, type DebtCurrency } from "@/lib/star-money";
import { parsePromiseAmount, type ManualKind } from "@/lib/star-financial-workspace";
type Student = {
 id:string;student_name:string;responsible_name:string|null;phone:string|null;course_name:string|null;class_name:string|null;
 status:string;source_status:string|null;source:string;currency_code:DebtCurrency;open_amount:number|null;due_date:string|null;
 updated_at:string;contract_reference:string|null;installment_reference:string|null;
};
type Item=Student&{language:FinancialLanguage|null;sourceLanguage?:LanguageSource;last_activity:string|null;has_draft:boolean;has_history:boolean;review_reasons:string[];dailyCategory:DailyCategory;newlyImported:boolean;has_prior_contact:boolean;qualification:{stage:Stage;nextReview:string|null;reviewDue:boolean;contactPaused:boolean;attempts:number}};
type Event={id:string;kind:string;channel:string;content:string;created_at:string;author:string;promised_amount:number|null;promised_date:string|null;currency_code:DebtCurrency|null};
type Detail={title:Student;timeline:Event[];hasOlder:boolean};
const endpoint="/api/star/financial-workspace";
const statuses:Record<string,string>={open:"Em aberto",unverified:"A conferir",paid:"Pago informado",cancelled:"Cancelado",disputed:"Contestado"};
const eventLabels:Record<string,string>={note:"Observação interna",contact:"Tentativa registrada",promise:"Promessa de pagamento",draft:"Rascunho não enviado",inbound:"Recebido · registro manual",outbound:"Realizado · registro manual",dispute:"Contestação",payment_confirmed:"Pagamento registrado",qualification:"Alteração de etapa"};
const channels:Record<string,string>={whatsapp:"WhatsApp · histórico importado",phone:"Telefone",email:"E-mail",in_person:"Presencial",other:"Outro canal autorizado",internal:"Interno"};
const date=(v:string|null)=>v?new Date(v+"T12:00:00").toLocaleDateString("pt-BR"):"Não informado";
const time=(v:string)=>new Date(v).toLocaleString("pt-BR");
async function getJson(url:string,signal:AbortSignal){
 const r=await fetch(url,{signal,credentials:"same-origin",cache:"no-store"});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error??"Falha na consulta.");return d;
}
async function postJson(url:string,body:Record<string,unknown>){
 const r=await fetch(url,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error??"Falha ao salvar.");return d;
}
export function FinancialWorkspace({unitId}:{unitId:string}){
 return <ReceivedInbox unitId={unitId}/>;
}
export function PortfolioWorkspace({unitId}:{unitId:string}){
 const [items,setItems]=React.useState<Item[]>([]);
 const [selected,setSelected]=React.useState<string|null>(null);
 const [detail,setDetail]=React.useState<Detail|null>(null);
 const [filter,setFilter]=React.useState("all");
 const [dailyRun,setDailyRun]=React.useState<{run_day:string;status:string;finished_at:string|null;counts:Record<string,number>|null}|null>(null);
 const [dailyFilter,setDailyFilter]=React.useState<DailyCategory|"all"|"imported">("all");
 const [stageFilter,setStageFilter]=React.useState<Stage|"all">("all");
 const [search,setSearch]=React.useState("");
 const [revision,setRevision]=React.useState(0);
 const [loading,setLoading]=React.useState(true);
 const [detailBusy,setDetailBusy]=React.useState(false);
 const [listError,setListError]=React.useState("");
 const [detailError,setDetailError]=React.useState("");
 const [mobile,setMobile]=React.useState<"list"|"conversation"|"details">("list");
 React.useEffect(()=>{
  const c=new AbortController();setLoading(true);setListError("");
  getJson(endpoint+"?unitId="+encodeURIComponent(unitId),c.signal).then(d=>{if(!c.signal.aborted){setItems(d.rows);setDailyRun(d.dailyRun??null);}}).catch(e=>{if(!c.signal.aborted)setListError(e.message);}).finally(()=>{if(!c.signal.aborted)setLoading(false);});
  return()=>c.abort();
 },[unitId,revision]);
 React.useEffect(()=>{
  const c=new AbortController();setDetailError("");
  if(!selected){setDetail(null);setDetailBusy(false);return;}
  setDetailBusy(true);
  getJson(endpoint+"?unitId="+encodeURIComponent(unitId)+"&titleId="+encodeURIComponent(selected),c.signal).then(d=>{if(!c.signal.aborted)setDetail(d);}).catch(e=>{if(!c.signal.aborted){setDetail(null);setDetailError(e.message);}}).finally(()=>{if(!c.signal.aborted)setDetailBusy(false);});
  return()=>c.abort();
 },[unitId,selected,revision]);
 const current=detail?.title.id===selected?detail:null;
 const visible=items.filter(t=>{
  const active=t.status==="open"&&t.source_status!=="not_returned";
  const matches=filter==="all"||(filter==="open"&&active)||(filter==="history"&&t.has_history)||(filter==="review"&&t.review_reasons.length>0)||(filter==="followup"&&t.qualification.reviewDue);
  return matches&&(dailyFilter==="all"||(dailyFilter==="imported"?t.newlyImported:t.dailyCategory===dailyFilter))&&(stageFilter==="all"||t.qualification.stage===stageFilter)&&[t.student_name,t.phone,t.course_name,t.responsible_name].some(v=>(v??"").toLowerCase().includes(search.toLowerCase()));
 });
 return <section className="overflow-hidden rounded-[20px] border border-slate-200 bg-white shadow-sm">
  <header className="flex flex-wrap items-center justify-between gap-3 border-b p-4"><div><h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-800"><MessageSquare className="h-5 w-5 text-orange-600"/> Central de Atendimento Financeiro</h2><p className="text-xs text-slate-500">Histórico de atendimentos · importação de conversa sob conferência · sem envio externo</p></div><button onClick={()=>setRevision(v=>v+1)} disabled={loading||detailBusy} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50"><RefreshCw className={"h-4 w-4 "+(loading?"animate-spin":"")}/> Atualizar</button></header>
  <div className="border-b bg-slate-50 p-3">
   <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">Rotina diária da carteira</h3><span className="text-xs text-slate-500">{dailyRun?dailyRun.run_day+" · "+({done:"Concluída",running:"Em execução",error:"Falha · revisar"}[dailyRun.status]??dailyRun.status):"Nenhuma execução registrada"}</span></div>
   <p className="mt-1 text-xs text-slate-500">Contagens atuais do CRM. Histórico externo não integrado não é considerado mensagem enviada.</p>
   <div className="mt-2 flex flex-wrap gap-2">{([["all","Todos",items.length],["imported","Incluídos hoje",items.filter(t=>t.newlyImported).length],...Object.entries(dailyLabels).map(([k,label])=>[k,label,items.filter(t=>t.dailyCategory===k).length])] as [DailyCategory|"all"|"imported",string,number][]).map(([k,label,n])=><button key={k} onClick={()=>setDailyFilter(k)} className={"rounded-lg border px-3 py-2 text-xs "+(dailyFilter===k?"border-orange-300 bg-orange-100 text-orange-800":"bg-white text-slate-600")}><strong>{n}</strong> {label}</button>)}</div>
  </div>
  <div className="grid min-h-[640px] lg:grid-cols-[260px_minmax(0,1fr)_280px] xl:grid-cols-[300px_minmax(0,1fr)_310px]">
   <aside className={(mobile==="list"?"flex":"hidden lg:flex")+" min-w-0 flex-col border-r"}>
    <div className="space-y-3 border-b p-3"><label className="flex items-center gap-2 rounded-lg border px-3 py-2"><Search className="h-4 w-4 text-slate-400"/><input aria-label="Buscar aluno ou telefone" placeholder="Buscar aluno ou telefone" value={search} onChange={e=>setSearch(e.target.value)} className="min-w-0 w-full bg-transparent text-sm outline-none"/></label>
     <div className="flex flex-wrap gap-1">{[["all","Todos"],["open","Em aberto"],["history","Com histórico"],["review","Conferir"],["followup","Revisão de retorno"]].map(([key,label])=><button key={key} onClick={()=>setFilter(key)} className={"rounded-md px-2 py-1 text-[11px] font-semibold "+(filter===key?"bg-orange-100 text-orange-800":"bg-slate-100 text-slate-600")}>{label}</button>)}</div>
     <select aria-label="Filtrar etapa" value={stageFilter} onChange={e=>setStageFilter(e.target.value as Stage|"all")} className="w-full rounded-lg border p-2 text-xs"><option value="all">Todas as etapas</option>{stages.map(stage=><option key={stage} value={stage}>{stageLabels[stage]} ({items.filter(i=>i.qualification.stage===stage).length})</option>)}</select>
     <p className="text-xs text-slate-500">{visible.length} de {items.length} registros</p>
    </div>
    {listError&&<p role="alert" className="p-3 text-xs text-red-700">{listError}</p>}
    <div className="max-h-[650px] flex-1 overflow-y-auto">{loading&&!items.length?<p className="p-4 text-sm text-slate-500">Carregando carteira…</p>:visible.map(t=><button key={t.id} onClick={()=>{setSelected(t.id);setMobile("conversation");}} className={"flex w-full gap-3 border-b px-3 py-4 text-left hover:bg-orange-50 "+(selected===t.id?"bg-orange-50 border-l-4 border-l-orange-500":"border-l-4 border-l-transparent")}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-100 font-bold text-orange-800">{t.student_name.trim().slice(0,2).toUpperCase()}</span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-slate-800">{t.student_name}</span><span className="block truncate text-xs text-slate-500">{t.phone??"Sem telefone"} · {t.currency_code}</span><span className="block truncate text-[11px] text-slate-500">{stageLabels[t.qualification.stage]} · {t.newlyImported?"Incluído hoje":dailyLabels[t.dailyCategory]}</span></span>
      {t.last_activity&&<Clock3 className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-400"/>}
    </button>)}{!loading&&!visible.length&&<p className="p-4 text-sm text-slate-500">Nenhum registro encontrado.</p>}</div>
   </aside>
   <main className={(mobile==="conversation"?"flex":"hidden lg:flex")+" min-w-0 flex-col bg-slate-50"}>
    {!selected?<div className="m-auto p-8 text-center text-slate-500"><MessageSquare className="mx-auto mb-3 h-10 w-10 text-slate-300"/><p className="font-semibold">Selecione um aluno</p><p className="text-sm">Consulte o histórico e registre atendimentos.</p></div>:<>
     <div className="flex items-center justify-between gap-2 border-b bg-white p-3"><button onClick={()=>setMobile("list")} aria-label="Voltar à lista" className="p-2 lg:hidden"><ArrowLeft className="h-5 w-5"/></button><div className="min-w-0 flex-1"><p className="truncate font-bold text-slate-800">{items.find(t=>t.id===selected)?.student_name??"Atendimento"}</p><p className="text-xs text-slate-500">Registros internos e histórico financeiro</p></div><button onClick={()=>setMobile("details")} className="rounded-lg border p-2 text-xs font-semibold lg:hidden">Dados do aluno</button></div>
     {detailError&&<p role="alert" className="p-4 text-sm text-red-700">{detailError}</p>}
     {detailBusy&&!current?<p className="p-4 text-sm text-slate-500">Carregando histórico…</p>:current?<><ChatImport key={selected} unitId={unitId} titleId={current.title.id} onSaved={()=>setRevision(v=>v+1)}/><Timeline events={current.timeline} hasOlder={current.hasOlder}/><EntryForm key={selected} unitId={unitId} student={current.title} onSaved={()=>setRevision(v=>v+1)}/></>:null}
    </>}
   </main>
   <aside className={(mobile==="details"?"block":"hidden lg:block")+" min-w-0 border-l bg-white"}>
    <div className="flex items-center gap-2 border-b p-4"><button onClick={()=>setMobile("conversation")} aria-label="Voltar ao atendimento" className="lg:hidden"><ArrowLeft className="h-5 w-5"/></button><UserRound className="h-4 w-4 text-orange-600"/><h3 className="font-bold">Dados do aluno</h3></div>
    {current?<><StudentDetails student={current.title} review={items.find(t=>t.id===selected)?.review_reasons??[]}/><div className="p-3">{items.find(t=>t.id===selected)&&<QualificationPanel key={current.title.id} unitId={unitId} item={items.find(t=>t.id===selected)!} onSaved={()=>setRevision(v=>v+1)}/>}
    {items.find(t=>t.id===selected)?.qualification.stage==="secretary"&&<details className="mt-3 rounded-lg border p-2"><summary className="cursor-pointer text-xs font-bold">Ferramentas internas da secretaria</summary><div className="mt-2"><FinancialEmployee key={current.title.id} unitId={unitId} titleId={current.title.id} currency={current.title.currency_code}/></div></details>}</div></>:<p className="p-4 text-sm text-slate-500">Selecione um aluno para ver os dados.</p>}
   </aside>
  </div>
 </section>;
}
function Timeline({events,hasOlder}:{events:Event[];hasOlder:boolean}){
 const end=React.useRef<HTMLDivElement>(null);
 React.useEffect(()=>{end.current?.scrollIntoView({block:"nearest"});},[events.length]);
 return <div className="max-h-[480px] min-h-[280px] flex-1 space-y-3 overflow-y-auto p-4">
  {hasOlder&&<p className="text-center text-xs text-slate-500">Exibindo os 200 registros mais recentes.</p>}
  {!events.length&&<div className="py-16 text-center text-sm text-slate-500"><Clock3 className="mx-auto mb-2 h-6 w-6 text-slate-400"/>Nenhum atendimento registrado.</div>}
  {events.map(e=><div key={e.id} className={"max-w-[90%] rounded-xl border p-3 shadow-sm "+(e.kind==="outbound"?"ml-auto border-orange-200 bg-orange-50":e.kind==="draft"?"border-dashed border-slate-300 bg-white":"border-slate-200 bg-white")}><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-bold text-slate-700">{e.channel==="whatsapp"?(e.kind==="inbound"?"Recebido · WhatsApp":"Enviado anteriormente · WhatsApp"):eventLabels[e.kind]??e.kind}</span><span className="text-[10px] text-slate-500">{time(e.created_at)}</span></div><p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-800">{e.kind==="qualification"?e.content.replace(/^([^:]+):/,(_,stage)=> (stageLabels[stage as Stage]??stage)+":"):e.content}</p>{e.kind==="promise"&&<p className="mt-2 font-semibold text-orange-700">{formatDebtMoney(e.promised_amount,e.currency_code??"UNKNOWN")} · {date(e.promised_date)}</p>}<p className="mt-2 text-[10px] text-slate-500">{e.author} · {channels[e.channel]??e.channel}</p></div>)}
  <div ref={end}/>
 </div>;
}
function StudentDetails({student:t,review}:{student:Student;review:string[]}){
 return <div className="space-y-4 p-4">
  <div className="text-center"><span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-orange-100 text-xl font-bold text-orange-800">{t.student_name.trim().slice(0,2).toUpperCase()}</span><h4 className="mt-3 font-bold text-slate-800">{t.student_name}</h4><p className="text-xs text-slate-500">{t.phone??"Telefone não informado"}</p></div>
  <div className="rounded-xl border border-orange-200 bg-orange-50 p-3"><p className="flex items-center gap-2 text-xs font-semibold text-orange-800"><Wallet className="h-4 w-4"/> Saldo informado</p><p className="mt-1 text-xl font-extrabold text-orange-900">{formatDebtMoney(t.open_amount,t.currency_code)}</p><p className="mt-1 text-xs text-orange-800">{t.source_status==="not_returned"?"Não retornou na última sincronização":statuses[t.status]??t.status}</p><p className="mt-2 text-xs text-slate-600">Não equivale a dívida conciliada ou confirmada.</p></div>
  {review.length>0&&<div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"><p className="font-bold">Conferência necessária</p>{review.map(reason=><p key={reason} className="mt-1">{reason}</p>)}</div>}
  <dl className="space-y-3 text-sm">{[["Responsável",t.responsible_name],["Curso",t.course_name],["Turma",t.class_name],["Contrato",t.contract_reference],["Parcela",t.installment_reference],["Vencimento",date(t.due_date)],["Moeda",t.currency_code],["Origem",t.source==="google_sheets"?"Google Sheets":t.source],["Atualizado",time(t.updated_at)]].map(([label,value])=><div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="break-words font-medium text-slate-800">{value??"Não informado"}</dd></div>)}</dl>
  <div className="rounded-lg bg-slate-100 p-3 text-xs text-slate-600">Confirme a identidade, o responsável financeiro e o saldo antes de negociar. Sem vencimento não é possível afirmar atraso.</div>
 </div>;
}
function EntryForm({unitId,student,onSaved}:{unitId:string;student:Student;onSaved:()=>void}){
 const [kind,setKind]=React.useState<ManualKind|"promise">("note");
 const [channel,setChannel]=React.useState("phone");
 const [content,setContent]=React.useState("");
 const [amount,setAmount]=React.useState("");
 const [due,setDue]=React.useState("");
 const [saving,setSaving]=React.useState(false);
 const [error,setError]=React.useState("");
 const [notice,setNotice]=React.useState("");
 const pending=React.useRef<{key:string;id:string}|null>(null);
 const canPromise=student.status==="open"&&student.source_status!=="not_returned"&&student.currency_code!=="UNKNOWN"&&(student.open_amount??0)>0;
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();if(saving)return;setError("");setNotice("");
  if(!content.trim())return setError("Informe o registro do atendimento.");
  setSaving(true);
  try{
   if(kind==="promise"){
    const n=parsePromiseAmount(amount);
    if(!canPromise||n===null||n>(student.open_amount??0)||!due||content.trim().length<4)throw Error("Informe valor, data e descrição válidos. O valor não pode superar o saldo informado.");
    const key=JSON.stringify([student.id,kind,n,due,content.trim()]);
    if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
    await postJson("/api/star/collection-actions",{unitId,titleId:student.id,requestId:pending.current.id,actionType:"promise",description:content,promisedAmount:n,promisedDate:due});
   }else{
    const key=JSON.stringify([student.id,kind,channel,content.trim()]);
    if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
    await postJson(endpoint,{unitId,titleId:student.id,requestId:pending.current.id,kind,channel,content});
   }
   pending.current=null;setContent("");setAmount("");setDue("");setNotice("Registro salvo no histórico.");onSaved();
  }catch(e){setError(e instanceof Error?e.message:"Falha ao salvar.");}finally{setSaving(false);}
 };
 return <form onSubmit={submit} className="space-y-3 border-t bg-white p-4">
  <div className="flex flex-wrap items-center gap-2"><FileText className="h-4 w-4 text-orange-600"/><span className="text-xs font-bold text-slate-700">Registrar atendimento</span><select aria-label="Tipo de registro" disabled={saving} value={kind} onChange={e=>setKind(e.target.value as typeof kind)} className="rounded-lg border p-2 text-xs"><option value="note">Observação interna</option><option value="inbound">Contato recebido (manual)</option><option value="outbound">Contato realizado (manual)</option><option value="promise" disabled={!canPromise}>Promessa de pagamento</option></select>{(kind==="inbound"||kind==="outbound")&&<select aria-label="Canal" disabled={saving} value={channel} onChange={e=>setChannel(e.target.value)} className="rounded-lg border p-2 text-xs">{Object.entries(channels).filter(([k])=>k!=="internal").map(([k,v])=><option key={k} value={k}>{v}</option>)}</select>}</div>
  {kind==="promise"&&<div className="grid gap-2 sm:grid-cols-2"><label className="text-xs text-slate-600">Valor prometido ({student.currency_code})<input required disabled={saving} inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="350,00" className="mt-1 w-full rounded-lg border p-2 text-sm"/></label><label className="text-xs text-slate-600">Data prometida<input required disabled={saving} type="date" value={due} onChange={e=>setDue(e.target.value)} className="mt-1 w-full rounded-lg border p-2 text-sm"/></label></div>}
  <textarea required maxLength={kind==="promise"?1500:3000} disabled={saving} value={content} onChange={e=>setContent(e.target.value)} placeholder="Registre o que aconteceu neste atendimento..." aria-label="Descrição do atendimento" rows={3} className="w-full resize-y rounded-xl border p-3 text-sm"/>
  {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}{notice&&<p role="status" className="text-xs text-green-700">{notice}</p>}
  <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-slate-500">Salva apenas no CRM. Não envia mensagens.</p><button type="submit" disabled={saving||!content.trim()} className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{saving?"Salvando…":"Registrar no histórico"}</button></div>
 </form>;
}

function QualificationPanel({unitId,item,onSaved}:{unitId:string;item:Item;onSaved:()=>void}){
 const [stage,setStage]=React.useState<Stage>(item.qualification.stage);
 const [reason,setReason]=React.useState("");
 const [saving,setSaving]=React.useState(false);
 const [error,setError]=React.useState("");
 const pending=React.useRef<{key:string;id:string}|null>(null);
 React.useEffect(()=>{setStage(item.qualification.stage);},[item.qualification.stage]);
 const save=async(e:React.FormEvent)=>{e.preventDefault();if(saving||reason.trim().length<4)return;setSaving(true);setError("");
 const key=JSON.stringify([stage,reason.trim()]);
 if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
 try{await postJson(endpoint,{action:"qualification_stage",unitId,titleId:item.id,stage,reason,requestId:pending.current.id});setReason("");pending.current=null;onSaved();}
 catch(e){setError(e instanceof Error?e.message:"Falha ao salvar.");}finally{setSaving(false);}};
 const q=item.qualification;
 const [verified,setVerified]=React.useState(false);
 const [lang,setLang]=React.useState<FinancialLanguage|"">(item.language??"");
 const [langConfirmed,setLangConfirmed]=React.useState(false);
 const [langSaving,setLangSaving]=React.useState(false);
 React.useEffect(()=>{setLang(item.language??"");setLangConfirmed(false);},[item.language]);
 const saveLanguage=async()=>{if(!lang||!langConfirmed||langSaving)return;setLangSaving(true);setError("");
 try{await postJson(endpoint,{action:"language_preference",unitId,titleId:item.id,language:lang,confirmed:true});setLangConfirmed(false);onSaved();}
 catch(e){setError(e instanceof Error?e.message:"Falha ao registrar idioma.");}finally{setLangSaving(false);}};
 return <section className="space-y-3 rounded-xl border border-orange-200 bg-orange-50/40 p-3">
 <h3 className="text-sm font-bold text-slate-800">Agente de primeiro contato</h3>
 <p className="rounded-lg bg-white p-2 text-xs font-semibold">{stageLabels[q.stage]}</p>
 <p className="text-xs text-slate-600">Contatos registrados: {q.attempts}{item.has_prior_contact?" · tentativa anterior registrada":""}</p>
 <p className="text-xs text-slate-600">{dailyLabels[item.dailyCategory]}</p>
 <details className="rounded-lg border bg-white p-2"><summary className="cursor-pointer text-xs font-bold">Idioma: {languageLabel(item.language)}</summary>
 <p className="mt-2 text-xs text-slate-500">Determinado pela coluna ARGENTINO ou pela preferência confirmada. Não depende da moeda.</p>
 <select aria-label="Idioma preferido" className="mt-2 w-full rounded border p-2 text-xs" value={lang} onChange={e=>{setLang(e.target.value as FinancialLanguage|"");setLangConfirmed(false);}}><option value="">Confirmar idioma</option><option value="pt">Português (Brasil)</option><option value="es">Español (Argentina)</option></select>
 <label className="mt-2 flex gap-2 text-xs"><input type="checkbox" checked={langConfirmed} onChange={e=>setLangConfirmed(e.target.checked)}/> Preferência confirmada pelo responsável.</label>
 <button type="button" disabled={!lang||!langConfirmed||langSaving} onClick={()=>void saveLanguage()} className="mt-2 rounded border px-3 py-2 text-xs font-bold disabled:opacity-50">Salvar idioma</button></details>
 {item.dailyCategory==="new"&&item.language&&<details className="rounded-lg border bg-white p-2"><summary className="cursor-pointer text-xs font-bold">Rascunho de primeiro contato</summary>
 <p className="mt-2 text-xs text-slate-500">Uso interno. Confira o histórico, autorização do canal e identidade antes de qualquer contato.</p>
 <p className="mt-2 text-xs">Idioma aplicado: {languageLabel(item.language)}</p>
 <label className="mt-2 flex items-start gap-2 text-xs"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Identidade do responsável e saldo conferidos.</label>
 <p className="mt-2 whitespace-pre-wrap rounded border p-2 text-xs">{qualificationTemplate(item.language,verified)}</p></details>}
 <p className="text-xs text-slate-600">{q.contactPaused?"Contato suspenso ou sob revisão.":q.reviewDue?"Revisão de retorno disponível.":q.nextReview?"Próxima revisão: "+time(q.nextReview):"Aguardando avaliação inicial."}</p>
 <form onSubmit={save} className="space-y-2">
 <label className="block text-xs">Atualizar etapa<select value={stage} onChange={e=>setStage(e.target.value as Stage)} className="mt-1 w-full rounded border bg-white p-2">{stages.map(s=><option key={s} value={s} disabled={s==="settled"&&item.status!=="paid"}>{stageLabels[s]}</option>)}</select></label>
 <textarea aria-label="Justificativa da etapa" placeholder="O que aconteceu neste atendimento?" rows={2} maxLength={1000} required value={reason} onChange={e=>setReason(e.target.value)} className="w-full rounded border p-2 text-xs"/>
 <button disabled={saving||reason.trim().length<4} className="w-full rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{saving?"Salvando...":"Registrar etapa"}</button>
 </form>{error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
 <p className="text-xs text-slate-500">Encaminhe os interessados à secretaria. Não é um envio de mensagem; a revisão não dispara contatos.</p>
 </section>;
}

function ChatImport({unitId,titleId,onSaved}:{unitId:string;titleId:string;onSaved:()=>void}){
 const [confirmed,setConfirmed]=React.useState(false);
 const [busy,setBusy]=React.useState(false);
 const [status,setStatus]=React.useState("");
 const run=async()=>{if(!confirmed||busy)return;setBusy(true);setStatus("");
 try{const r=await postJson(endpoint,{action:"import_chat",unitId,titleId,confirmed:true});
 setStatus(r.imported+" novas mensagens · "+r.duplicates+" já registradas · "+r.ignored+" não importadas."+(r.possiblyIncomplete?" Limite atingido; histórico pode estar incompleto.":""));onSaved();}
 catch(e){setStatus(e instanceof Error?e.message:"Falha de consulta.");}finally{setBusy(false);}};
 return <details className="border-b bg-white p-3"><summary className="cursor-pointer text-xs font-bold text-orange-700">Importar histórico existente do WhatsApp</summary>
 <div className="mt-2 space-y-2 text-xs text-slate-600"><p>Consulta de até 100 mensagens de texto dos últimos 30 dias. Não envia mensagens nem marca como lida.</p>
 <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirmei que o telefone pertence ao responsável e que esta conversa é pertinente ao atendimento financeiro.</label>
 <button disabled={!confirmed||busy} onClick={()=>void run()} className="rounded border px-3 py-2 font-bold disabled:opacity-50">{busy?"Importando…":"Consultar conversa"}</button>
 {status&&<p role="status">{status}</p>}</div></details>;
}
