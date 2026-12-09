import * as React from "react";
import {Bot,Settings2,ShieldCheck} from "lucide-react";
import {formatDebtMoney,type DebtCurrency} from "@/lib/star-money";
import {defaultEmployeePolicy,type EmployeePolicy,type EmployeeIntent,type EmployeeRequest} from "@/lib/star-financial-employee";
type Run={id:string;mode:"rules"|"model";created_at?:string;result:{stage:"review"|"draft";reasons:string[];reminders:string[];advice:string|null;language:"pt"|"es";policyConfigured:boolean;proposal:{currency:DebtCurrency;originalCents:number;totalCents:number;discountPct:number;schedule:number[]}|null}};
type State={policy:EmployeePolicy;configured:boolean;modelConfigured:boolean;canConfigure:boolean;history:Run[]};
const endpoint="/api/star/financial-employee";
async function load(url:string,options:RequestInit={}){
 const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...options});const d=await r.json().catch(()=>({}));
 if(!r.ok)throw Error(d.error??"Falha na operação.");return d;
}
export function FinancialEmployee({unitId,titleId,currency}:{unitId:string;titleId:string;currency:string}){
 const [state,setState]=React.useState<State|null>(null);
 const [policy,setPolicy]=React.useState(defaultEmployeePolicy);
 const [intent,setIntent]=React.useState<EmployeeIntent>("review");
 const [installments,setInstallments]=React.useState(1);
 const [discountPct,setDiscountPct]=React.useState(0);
 const [language,setLanguage]=React.useState<"pt"|"es">(currency==="ARS"?"es":"pt");
 const [verified,setVerified]=React.useState(false);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [run,setRun]=React.useState<Run|null>(null);
 const [revision,setRevision]=React.useState(0);
 const [expanded,setExpanded]=React.useState(false);
 const pending=React.useRef<{key:string;id:string}|null>(null);
 React.useEffect(()=>{
  const c=new AbortController();
  load(endpoint+"?"+new URLSearchParams({unitId,titleId}),{signal:c.signal}).then(d=>{if(!c.signal.aborted){setState(d);setPolicy(d.policy);}}).catch(e=>{if(!c.signal.aborted)setError(e.message);});
  return()=>c.abort();
 },[unitId,titleId,revision]);
 const post=async(body:Record<string,unknown>)=>load(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({unitId,...body})});
 const execute=async()=>{
  if(busy||!state)return;setBusy(true);setError("");setRun(null);
  const input:EmployeeRequest={intent,installments:intent==="installments"?installments:1,discountPct:intent==="review"?0:discountPct,language,verified};
  const key=JSON.stringify(input);if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
  try{const result=await post({action:"run",titleId,requestId:pending.current.id,input});setRun(result);pending.current=null;setRevision(n=>n+1);}catch(e){setError(e instanceof Error?e.message:"Falha ao executar.");}finally{setBusy(false);}
 };
 const save=async()=>{
  if(busy)return;setBusy(true);setError("");try{await post({action:"policy",policy});setRun(null);setVerified(false);setRevision(n=>n+1);}catch(e){setError(e instanceof Error?e.message:"Falha ao salvar.");}finally{setBusy(false);}
 };
 const result=run?.result;
 return <section className="space-y-3 rounded-xl border border-orange-200 bg-orange-50/40 p-3">
  <button onClick={()=>setExpanded(v=>!v)} className="flex w-full items-center justify-between gap-2 text-left"><span className="flex items-center gap-2 font-bold text-slate-800"><Bot className="h-5 w-5 text-orange-600"/> Funcionário financeiro</span><span className="text-xs text-orange-700">{expanded?"Recolher":"Abrir"}</span></button>
  <p className="text-xs text-slate-600">{state?.modelConfigured?"Modelo configurado · recomendações internas":"Motor de regras ativo · modelo ainda não configurado"}</p>
  {expanded&&<>
   {error&&<p role="alert" className="text-xs text-red-700">{error}</p>}
   {!state?<p className="text-xs text-slate-500">Consultando configuração...</p>:<>
    <div className="flex items-center gap-2 text-xs text-slate-600"><ShieldCheck className="h-4 w-4 shrink-0 text-orange-600"/>{state.configured?"Política da direção":"Padrão conservador"}: até {state.policy.maxInstallments} parcela(s), desconto máximo {state.policy.maxDiscountPct}%.</div>
    {state.canConfigure&&<details className="rounded-lg border bg-white p-2"><summary className="cursor-pointer text-xs font-bold"><Settings2 className="mr-1 inline h-3.5 w-3.5"/> Política da unidade</summary><div className="mt-2 space-y-2"><label className="block text-xs">Máximo de parcelas<input type="number" min={1} max={24} value={policy.maxInstallments} onChange={e=>setPolicy(p=>({...p,maxInstallments:Number(e.target.value)}))} className="mt-1 w-full rounded border p-2"/></label><label className="block text-xs">Desconto máximo (%)<input type="number" min={0} max={100} value={policy.maxDiscountPct} onChange={e=>setPolicy(p=>({...p,maxDiscountPct:Number(e.target.value)}))} className="mt-1 w-full rounded border p-2"/></label><button disabled={busy} onClick={()=>void save()} className="rounded bg-slate-800 px-3 py-2 text-xs font-bold text-white">Salvar política</button></div></details>}
    <label className="block text-xs font-semibold">Tarefa<select value={intent} onChange={e=>{setIntent(e.target.value as EmployeeIntent);setRun(null);}} className="mt-1 w-full rounded border bg-white p-2"><option value="review">Analisar situação</option><option value="full">Simular pagamento integral</option><option value="installments">Simular parcelamento</option></select></label>
    {intent==="installments"&&<label className="block text-xs">Parcelas<input type="number" min={1} max={state.policy.maxInstallments} value={installments} onChange={e=>setInstallments(Number(e.target.value))} className="mt-1 w-full rounded border p-2"/></label>}
    {intent!=="review"&&<><label className="block text-xs">Desconto (%)<input type="number" min={0} max={state.policy.maxDiscountPct} value={discountPct} onChange={e=>setDiscountPct(Number(e.target.value))} className="mt-1 w-full rounded border p-2"/></label><label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Confirmei o responsável e conciliei o saldo informado.</label></>}
    <label className="block text-xs">Idioma<select value={language} onChange={e=>setLanguage(e.target.value as "pt"|"es")} className="mt-1 w-full rounded border bg-white p-2"><option value="pt">Português</option><option value="es">Español</option></select></label>
    <button disabled={busy} onClick={()=>void execute()} className="w-full rounded-lg bg-orange-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{busy?"Processando...":"Executar tarefa"}</button>
    {result&&<div className="space-y-2 rounded-lg border bg-white p-3 text-xs"><strong>{result.stage==="draft"?"Simulação interna · requer aprovação":"Análise de conferência"}</strong>{result.reasons.map(reason=><p key={reason} className="text-amber-800">{reason}</p>)}{result.proposal&&<><p>Total: <strong>{formatDebtMoney(result.proposal.totalCents/100,result.proposal.currency)}</strong></p><p>Desconto: {result.proposal.discountPct}%</p>{result.proposal.schedule.map((c,i)=><p key={i}>Parcela {i+1}: {formatDebtMoney(c/100,result.proposal!.currency)}</p>)}</>}{result.advice&&<p>{result.advice}</p>}{result.reminders.map(x=><p key={x} className="text-slate-500">{x}</p>)}</div>}
    <div className="space-y-1"><p className="text-xs font-bold">Memória de análises ({state.history.length})</p>{state.history.map(h=><button key={h.id} onClick={()=>setRun(h)} className="block w-full rounded border bg-white p-2 text-left text-xs">{h.result.proposal?"Simulação salva":"Conferência salva"} · {h.created_at?new Date(h.created_at).toLocaleString("pt-BR"):""} · {h.mode==="model"?"Modelo":"Regras"}</button>)}</div>
    <p className="text-xs text-slate-500">Não envia mensagens, não confirma pagamentos e não formaliza acordos. Simulações antigas devem ser recalculadas antes de uso.</p>
   </>}
  </>}
 </section>;
}
