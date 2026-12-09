import {InboxNegotiation} from "@/components/star/InboxNegotiation";
import * as React from "react";
import {Wallet,AlertCircle,History,GraduationCap} from "lucide-react";
import {formatDebtMoney,type DebtCurrency} from "@/lib/star-money";
import {languageLabel} from "@/lib/star-language";
import type {FinancialContext} from "@/lib/star-inbox-financial-context";
const stages:Record<string,string>={new:"Novo",waiting:"Aguardando retorno",responded:"Respondeu",interested:"Interessado",secretary:"Com a secretária",agreement:"Acordo",settled:"Quitado",no_return:"Sem retorno",disputed:"Contestação",wrong_number:"Número incorreto",suspended:"Suspenso",payment_review:"Pagamento em análise"};
const statuses:Record<string,string>={open:"Em aberto",paid:"Pago",cancelled:"Cancelado",disputed:"Contestado"};
const emptyLabels={unidentified:"O WhatsApp ainda não informou um telefone verificável.",not_found:"Nenhum cadastro encontrado com este telefone na unidade.",ambiguous:"Mais de uma correspondência ou identidade divergente. É necessário conferir o cadastro."};
export function InboxFinancialContext({unitId,chat}:{unitId:string;chat:string}){
 const [context,setContext]=React.useState<FinancialContext|null>(null);
 const [error,setError]=React.useState(false);
 React.useEffect(()=>{
  const controller=new AbortController();let running=false;
  async function load(){
   if(running||controller.signal.aborted)return;running=true;
   try{const r=await fetch("/api/star/received-inbox?"+new URLSearchParams({unitId,chat,context:"1"}),{credentials:"same-origin",cache:"no-store",signal:controller.signal});
    if(!r.ok)throw Error("context");
    const data=await r.json() as FinancialContext;
    if(!controller.signal.aborted){setContext(data);setError(false);}
   }catch{if(!controller.signal.aborted){setContext(null);setError(true);}}
   finally{running=false;}
  }
  void load();const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void load()},15000);
  return()=>{controller.abort();window.clearInterval(timer)};
 },[unitId,chat]);
 const c=context?.candidate;
 return <section className="border-t px-4 py-4 text-sm space-y-3"><h3 className="flex items-center gap-2 font-semibold text-slate-800"><Wallet className="h-4 w-4 text-orange-600"/> Contexto financeiro</h3>
 {error?<p className="text-xs text-red-700">Não foi possível consultar a carteira.</p>:!context?<p className="text-xs text-slate-500">Consultando a carteira…</p>:!c?<p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{emptyLabels[context.status as keyof typeof emptyLabels]??"Cadastro não identificado."}</p>:<>
 <p className="flex gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><AlertCircle className="h-4 w-4 shrink-0"/> Correspondência de telefone. Confirme o responsável antes de informar débitos.</p>
 <div className="space-y-1"><p className="text-xs text-slate-500">Possível cadastro</p><p className="font-semibold break-words">{c.studentName}</p>{c.course&&<p className="flex gap-1.5 text-xs text-slate-600"><GraduationCap className="h-4 w-4 shrink-0"/>{c.course}{c.className?" · "+c.className:""}</p>}</div>
 <div className="rounded-xl border bg-slate-50 p-3"><p className="text-xs text-slate-500">Saldo informado</p><p className="text-xl font-bold text-slate-800">{formatDebtMoney(c.amount,(["BRL","ARS"].includes(c.currency)?c.currency:"UNKNOWN") as DebtCurrency)}</p><p className="text-xs text-slate-600 mt-1">{statuses[c.financialStatus]??"Situação a conferir"} · {c.dueDate?c.dueDate.split("-").reverse().join("/"):"Sem vencimento informado"}</p></div>
 <dl className="space-y-2"><div><dt className="text-xs text-slate-500">Idioma</dt><dd>{languageLabel(c.language)}</dd></div><div><dt className="text-xs text-slate-500">Etapa</dt><dd>{stages[c.stage]??"A conferir"}</dd></div></dl>
 {c.reviewReasons.length>0&&<div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><p className="font-semibold mb-1">Pendências</p><ul className="space-y-1 list-disc pl-4">{c.reviewReasons.map((reason,i)=><li key={i}>{reason}</li>)}</ul></div>}
 <h4 className="flex items-center gap-1.5 font-semibold text-xs text-slate-700"><History className="h-4 w-4"/> Histórico financeiro recente</h4>
 {c.timeline.length===0?<p className="text-xs text-slate-500">Nenhum registro anterior.</p>:<div className="space-y-2">{c.timeline.map(e=><div key={e.id} className="rounded-lg border p-2"><p className="text-xs text-slate-500">{new Date(e.created_at).toLocaleString("pt-BR")}</p><p className="text-xs whitespace-pre-wrap break-words">{e.content}</p></div>)}</div>}
 </>}
 <InboxNegotiation key={unitId+":"+chat} unitId={unitId} chat={chat}/>
 </section>;
}
