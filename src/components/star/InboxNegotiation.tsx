import * as React from "react";
import {Bot} from "lucide-react";
import type {NegotiationGuidance} from "@/lib/star-negotiation";
const routes={pause:"Interromper contato · revisão humana",verify_identity:"Confirmar identidade do responsável",review:"Revisar condições financeiras",secretary:"Encaminhamento à secretaria",clarify:"Esclarecer intenção"};
export function InboxNegotiation({unitId,chat}:{unitId:string;chat:string}){
 const [data,setData]=React.useState<NegotiationGuidance|null>(null);
 const [error,setError]=React.useState(false);
 const [pilot,setPilot]=React.useState<{state:string;reason:string;summary?:string}|null>(null);
 React.useEffect(()=>{
 const c=new AbortController();let busy=false;
 async function load(){if(busy||c.signal.aborted)return;busy=true;try{
 const r=await fetch("/api/star/received-inbox?"+new URLSearchParams({unitId,chat,negotiation:"1"}),{credentials:"same-origin",cache:"no-store",signal:c.signal});
 if(!r.ok)throw Error("guidance");const d=await r.json();if(!c.signal.aborted){setData(d);setError(false);}
 const p=await fetch("/api/star/received-inbox?"+new URLSearchParams({unitId,chat,pilotReply:"1"}),{credentials:"same-origin",cache:"no-store",signal:c.signal});if(p.ok){const value=await p.json();if(!c.signal.aborted)setPilot(value);}
 }catch{if(!c.signal.aborted){setData(null);setError(true);}}finally{busy=false;}}
 void load();const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void load()},15000);
 return()=>{c.abort();window.clearInterval(timer)};
 },[unitId,chat]);
 return <div className="rounded-xl border border-orange-200 bg-orange-50/40 p-3 space-y-2 text-xs"><h4 className="flex items-center gap-2 font-semibold text-slate-800"><Bot className="h-4 w-4 text-orange-600"/> Funcionário financeiro</h4>
 {error?<p className="text-red-700">Análise indisponível.</p>:!data?<p className="text-slate-500">Analisando conversa…</p>:<>
 <p className="font-semibold">{data.summary}</p>
 <p className="rounded bg-white p-2 font-medium text-slate-800">{routes[data.route]}</p>
 {data.reasons.map((reason,i)=><p key={i} className="text-slate-600">{reason}</p>)}
 <p className="text-slate-500">{data.policyConfigured?"Política da direção":"Política ainda não configurada"}: até {data.policy.maxInstallments} parcela(s), desconto máximo {data.policy.maxDiscountPct}%.</p>
 {pilot?<div className="rounded border bg-white p-2"><p className="font-semibold">Revisão da secretaria</p><p>{pilot.reason}</p>{pilot.summary&&<p>{pilot.summary}</p>}<p>{pilot.state==="accepted"?"Resposta contextual aceita":pilot.state==="stop"?"Contato suspenso":pilot.state==="handoff"||pilot.state==="review"?"Aguardando revisão humana":pilot.state==="model_error"?"Falha de geração; nova tentativa limitada":pilot.state==="generating"?"IA processando":pilot.state==="unconfirmed"||pilot.state==="attempting"?"Envio a conferir":"Aguardando nova mensagem"}</p></div>:<p className="text-slate-500">Orientação interna · sem proposta automática.</p>}
 </>}</div>;
}
