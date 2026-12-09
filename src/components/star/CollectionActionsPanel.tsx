import * as React from "react";
import { CheckCircle2, Clock3, FileText, MessageCircle, PhoneCall } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDebtMoney, type DebtCurrency } from "@/lib/star-money";

export type CollectionTitle = {
  id:string; student_name:string;responsible_name:string|null;phone:string|null;
  course_name:string|null;class_name:string|null;due_date:string|null;
  open_amount:number|null;currency_code:DebtCurrency;amount_original:string;status:string;overdue_days:number|null;source:string;
};
type Action = {id:string;action_type:string;description:string;promised_amount:number|null;currency_code:DebtCurrency;promised_date:string|null;created_at:string;user_name:string};
export function CollectionActionsPanel({title,unitId,onClose}:{
  title:CollectionTitle|null;unitId:string;onClose:()=>void;
}){
 const [actions,setActions]=React.useState<Action[]>([]);
 const [actionType,setActionType]=React.useState<"note"|"contact"|"promise">("note");
 const [description,setDescription]=React.useState("");
 const [promisedAmount,setPromisedAmount]=React.useState("");
 const [promisedDate,setPromisedDate]=React.useState("");
 const [loading,setLoading]=React.useState(false);
 const [saving,setSaving]=React.useState(false);
 const [error,setError]=React.useState("");
 const [notice,setNotice]=React.useState("");
 const [reload,setReload]=React.useState(0);
 React.useEffect(()=>{
  if(!title)return;const controller=new AbortController();setLoading(true);setError("");setNotice("");
  fetch(`/api/star/collection-actions?unitId=${encodeURIComponent(unitId)}&titleId=${encodeURIComponent(title.id)}`,{
    credentials:"same-origin",cache:"no-store",signal:controller.signal
  }).then(async r=>{const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error??"Falha ao carregar histórico.");return data;})
  .then(d=>{if(!controller.signal.aborted)setActions(d.actions??[]);})
  .catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Erro no histórico.");})
  .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[title?.id,unitId,reload]);
 const save=async(event:React.FormEvent<HTMLFormElement>)=>{
  event.preventDefault();if(!title)return;setSaving(true);setError("");setNotice("");
  try{
   const request={unitId,titleId:title.id,actionType,description,
    promisedAmount:actionType==="promise"?Number((promisedAmount.includes(",")
      ?promisedAmount.replace(/\./g,"").replace(",",".")
      :/^\d{1,3}(?:\.\d{3})+$/.test(promisedAmount)?promisedAmount.replace(/\./g,""):promisedAmount).trim()):null,
    promisedDate:actionType==="promise"?promisedDate:null};
   const response=await fetch("/api/star/collection-actions",{
     method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(request)
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.error??"Não foi possível salvar a ação.");
   setNotice("Ação registrada no histórico.");setDescription("");setPromisedAmount("");setPromisedDate("");
   setReload(n=>n+1);
  }catch(e){setError(e instanceof Error?e.message:"Falha no registro.");}
  finally{setSaving(false);}
 };
 return <Dialog open={!!title} onOpenChange={open=>{if(!open)onClose();}}>
  <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto rounded-[22px]">
   <DialogHeader><DialogTitle className="text-xl font-extrabold text-[#1D2129]">Dossiê de cobrança</DialogTitle></DialogHeader>
   {title?<div className="space-y-5">
    <div className="rounded-xl border border-orange-100 bg-orange-50/50 p-4">
     <p className="text-lg font-bold text-[#242630]">{title.student_name}</p>
     <p className="mt-1 text-xs text-slate-600">{title.course_name??"Curso não informado"}{title.class_name?" · "+title.class_name:""}</p>
     <div className="mt-3 flex flex-wrap gap-3 text-sm">
      <span className="font-bold text-orange-700">{formatDebtMoney(title.open_amount,title.currency_code)}</span>
      <span className="text-slate-600">Vencimento: {title.due_date?new Date(title.due_date+"T12:00:00Z").toLocaleDateString("pt-BR"):"Não informado"}</span>
      <span className="font-semibold text-red-700">{title.overdue_days!=null&&title.overdue_days>0?title.overdue_days+" dias de atraso":title.due_date?"A vencer":"Vencimento a conferir"}</span>
     </div>
     {title.open_amount===null&&title.amount_original?<p className="mt-2 text-xs text-amber-800">Valor na planilha: {title.amount_original} (revisar antes de negociar).</p>:null}
    {title.currency_code==="ARS"&&/^R\$/i.test(title.amount_original.trim())?<p className="mt-2 text-xs text-amber-800">A planilha apresenta o símbolo R$ ({title.amount_original}), mas a coluna ARGENTINO indica ARS. Confirme a moeda antes de negociar.</p>:null}
    {title.currency_code==="UNKNOWN"?<p className="mt-2 text-xs font-semibold text-amber-800">Confirme a moeda antes de registrar um acordo.</p>:null}
    {title.responsible_name?<p className="mt-2 text-xs text-slate-500">Responsável financeiro: {title.responsible_name}</p>:null}
     {title.phone?<p className="mt-1 text-xs text-slate-500">Telefone registrado: {title.phone}</p>:null}
    </div>
    <form onSubmit={save} className="space-y-3">
     <h3 className="flex items-center gap-2 font-bold text-[#22252D]"><FileText className="h-4 w-4 text-[#16006C]"/> Registrar atendimento</h3>
     <div className="grid grid-cols-3 gap-2">{[
      {value:"note",label:"Observação",icon:FileText},{value:"contact",label:"Tentativa",icon:PhoneCall},{value:"promise",label:"Promessa",icon:CheckCircle2}
     ].map(item=><button key={item.value} type="button" onClick={()=>setActionType(item.value as typeof actionType)}
       className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-semibold ${actionType===item.value?"border-orange-300 bg-orange-50 text-[#F06709]":"border-slate-200 text-slate-600 hover:border-orange-200"}`}><item.icon className="h-3.5 w-3.5"/>{item.label}</button>)}</div>
     {actionType==="promise"?<div className="grid gap-2 sm:grid-cols-2">
      <label className="text-xs font-semibold text-slate-700">Valor prometido ({title.currency_code==="UNKNOWN"?"moeda a confirmar":title.currency_code})
       <input required inputMode="decimal" type="text" placeholder="350,00" value={promisedAmount} onChange={e=>setPromisedAmount(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/>
      </label>
      <label className="text-xs font-semibold text-slate-700">Data prometida
       <input required type="date" value={promisedDate} onChange={e=>setPromisedDate(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2.5 text-sm"/>
      </label>
     </div>:null}
     <label className="block text-xs font-semibold text-slate-700">Descrição
      <textarea required minLength={4} maxLength={1500} value={description} onChange={e=>setDescription(e.target.value)}
       placeholder="Descreva o que foi conversado ou a condição acordada…"
       className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm" rows={3}/>
     </label>
     {error?<p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-800">{error}</p>:null}
     {notice?<p role="status" className="rounded-lg bg-green-50 p-2 text-xs text-green-800">{notice}</p>:null}
     <button disabled={saving} type="submit" className="rounded-lg bg-[#16006C] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-60">
      {saving?"Salvando…":"Registrar no histórico"}
     </button>
     <p className="text-xs text-slate-400">O registro não confirma quitação nem dispara mensagens automaticamente.</p>
    </form>
    <div><h3 className="flex items-center gap-2 font-bold text-[#252731]"><Clock3 className="h-4 w-4 text-[#16006C]"/> Histórico de ações</h3>
     {loading?<p className="mt-3 text-sm text-slate-400">Consultando histórico…</p>:
      actions.length===0?<p className="mt-3 rounded-lg bg-slate-50 p-4 text-sm text-slate-400">Nenhuma ação registrada.</p>:
      <div className="mt-3 space-y-2">{actions.map(a=><div key={a.id} className="rounded-xl border border-slate-100 p-3">
       <div className="flex justify-between gap-3 text-xs"><span className="font-bold text-[#252733]">{a.action_type==="promise"?"Promessa de pagamento":a.action_type==="contact"?"Contato registrado":"Observação"}</span><span className="text-slate-400">{new Date(a.created_at).toLocaleString("pt-BR")}</span></div>
       <p className="mt-2 text-sm text-slate-600">{a.description}</p>
       {a.action_type==="promise"?<p className="mt-1 text-xs font-semibold text-orange-700">{formatDebtMoney(a.promised_amount,a.currency_code)} · {a.promised_date}</p>:null}
       <p className="mt-2 text-[11px] text-slate-400">{a.user_name}</p>
      </div>)}</div>}
    </div>
   </div>:null}
  </DialogContent>
 </Dialog>;
}
