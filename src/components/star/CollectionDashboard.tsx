import * as React from "react";
import {CalendarClock,CircleDollarSign,Users,Wallet} from "lucide-react";
import {formatDebtMoney} from "@/lib/star-money";
type Summary={activeCount:number;reportedBRL:number;reportedARS:number;undatedCount:number};
export function CollectionDashboard({unitId}:{unitId:string}){
 const [summary,setSummary]=React.useState<Summary|null>(null);
 const [error,setError]=React.useState("");
 const [revision,setRevision]=React.useState(0);
 React.useEffect(()=>{
  const c=new AbortController();setSummary(null);setError("");
  fetch("/api/star/collections?"+new URLSearchParams({unitId,page:"1"}),{credentials:"same-origin",cache:"no-store",signal:c.signal})
   .then(async r=>{if(!r.ok)throw Error("Não foi possível consultar a carteira.");return r.json()})
   .then(d=>{if(!c.signal.aborted)setSummary(d.summary)})
   .catch(()=>{if(!c.signal.aborted)setError("Não foi possível consultar os indicadores da carteira.")});
  return()=>c.abort();
 },[unitId,revision]);
 return <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-bold">Carteira de cobrança Star</h2><p className="text-xs text-slate-500">Valores informados na planilha, separados por moeda.</p></div><button onClick={()=>setRevision(v=>v+1)} className="rounded-lg border bg-white px-3 py-2 text-xs font-bold">Atualizar indicadores</button></div>
 {error?<p role="alert" className="text-sm text-red-700">{error}</p>:!summary?<p className="text-sm text-slate-500">Carregando indicadores…</p>:<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
   {[
    {label:"Contatos na carteira",value:String(summary?.activeCount??0),icon:Users},
    {label:"Valores informados · BRL",value:formatDebtMoney(summary?.reportedBRL??0,"BRL"),icon:CircleDollarSign},
    {label:"Valores informados · ARS",value:formatDebtMoney(summary?.reportedARS??0,"ARS"),icon:Wallet},
    {label:"Sem data de vencimento",value:String(summary?.undatedCount??0),icon:CalendarClock},
   ].map(c=><div key={c.label} className="rounded-[20px] border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center gap-3"><span className="rounded-xl bg-orange-50 p-3 text-[#16006C]"><c.icon className="h-5 w-5"/></span><div><p className="text-xs text-slate-500">{c.label}</p><p className="mt-1 text-2xl font-bold text-[#23252D]">{c.value}</p></div></div></div>)}
  </div>}</section>;
}
