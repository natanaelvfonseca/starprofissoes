import * as React from "react";
import {Settings2} from "lucide-react";
import {defaultEmployeePolicy,type EmployeePolicy,parseEmployeePolicy} from "@/lib/star-financial-employee";
export function NegotiationPolicySettings({unitId}:{unitId:string}){
 const [policy,setPolicy]=React.useState<EmployeePolicy>(defaultEmployeePolicy);
 const [loaded,setLoaded]=React.useState(false),[configured,setConfigured]=React.useState(false),[allowed,setAllowed]=React.useState(false),[busy,setBusy]=React.useState(false),[feedback,setFeedback]=React.useState("");
 const endpoint="/api/star/financial-employee";
 React.useEffect(()=>{
 const c=new AbortController();
 fetch(endpoint+"?"+new URLSearchParams({unitId}),{credentials:"same-origin",cache:"no-store",signal:c.signal}).then(async r=>{if(!r.ok)throw Error();const d=await r.json();if(!c.signal.aborted){setPolicy(d.policy);setConfigured(d.configured);setAllowed(d.canConfigure);setLoaded(true);}}).catch(()=>{if(!c.signal.aborted)setFeedback("Não foi possível carregar a política.");});
 return()=>c.abort();
 },[unitId]);
 async function save(){
 if(!allowed||busy||!parseEmployeePolicy(policy))return;
 setBusy(true);setFeedback("");
 try{const r=await fetch(endpoint,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({unitId,action:"policy",policy})});if(!r.ok)throw Error();setConfigured(true);setFeedback("Condições salvas pela direção.");}catch{setFeedback("Não foi possível salvar as condições.");}finally{setBusy(false);}
 }
 return <section className="rounded-xl border bg-white p-5 space-y-3"><h2 className="flex items-center gap-2 text-lg font-bold"><Settings2 className="h-5 w-5 text-orange-600"/> Política de negociação</h2><p className="text-sm text-slate-600">Limites internos para pagamento integral e parcelamento. Não habilita envio ou aprovação automática de acordos.</p>
 <p className="text-xs text-slate-500">{configured?"Política registrada":"Nenhuma política da direção registrada."}</p>
 {loaded&&<div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Máximo de parcelas<input disabled={!allowed||busy} className="mt-1 block w-full rounded-lg border p-2" type="number" min={1} max={24} value={policy.maxInstallments} onChange={e=>setPolicy(p=>({...p,maxInstallments:Number(e.target.value)}))}/></label><label className="text-sm">Desconto máximo (%)<input disabled={!allowed||busy} className="mt-1 block w-full rounded-lg border p-2" type="number" min={0} max={100} value={policy.maxDiscountPct} onChange={e=>setPolicy(p=>({...p,maxDiscountPct:Number(e.target.value)}))}/></label></div>}
 {allowed&&<button disabled={busy||!parseEmployeePolicy(policy)} onClick={()=>void save()} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy?"Salvando…":"Salvar condições"}</button>}
 {feedback&&<p role="status" className="text-sm text-slate-600">{feedback}</p>}
 </section>;
}
