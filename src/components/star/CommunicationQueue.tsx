import {languageLabel,type FinancialLanguage} from "@/lib/star-language";
import * as React from "react";
import { ClipboardList, RefreshCw } from "lucide-react";
import { neutralFinancialMessage } from "@/lib/star-communication";
type Row = {language:FinancialLanguage|null;draft_language:FinancialLanguage|null;id:string;student_name:string;phone:string|null;currency_code:string;due_date:string|null;reasons:string[];draft_id:string|null;draft_message:string|null;draft_at:string|null};
export function CommunicationQueue({unitId,canPrepare,revision}:{unitId:string;canPrepare:boolean;revision:number}){
 const [rows,setRows]=React.useState<Row[]>([]);
 const [error,setError]=React.useState("");
 const [loading,setLoading]=React.useState(true);
 const [saving,setSaving]=React.useState(false);
 const [reload,setReload]=React.useState(0);
 const [filter,setFilter]=React.useState("all");
 const [search,setSearch]=React.useState("");
 const [selected,setSelected]=React.useState<Row|null>(null);
 const language=selected?.language??null;
 React.useEffect(()=>{
   setRows([]);setSelected(null);setError("");setLoading(true);
   if(!unitId)return;
   const controller=new AbortController();
   fetch("/api/star/collections?queue=1&unitId="+encodeURIComponent(unitId),{credentials:"same-origin",cache:"no-store",signal:controller.signal})
    .then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error);return d;})
    .then(d=>{if(!controller.signal.aborted)setRows(d.rows);})
    .catch(e=>{if(!controller.signal.aborted)setError(e.message);})
    .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
   return ()=>controller.abort();
 },[unitId,revision,reload]);
 const prepare=async()=>{
   if(!selected||saving||!canPrepare)return;
   setSaving(true);setError("");
   try{
    const r=await fetch("/api/star/collections",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"prepare_draft",unitId,titleId:selected.id,language})});
    const d=await r.json();if(!r.ok)throw new Error(d.error??"Falha ao preparar.");
    setSelected(null);setReload(n=>n+1);
   }catch(e){setError(e instanceof Error?e.message:"Falha ao preparar.");}finally{setSaving(false);}
 };
 const visible=rows.filter(r=>{
   const state=r.reasons.length?"review":r.draft_id?"draft":"ready";
   return (filter==="all"||state===filter)&&[r.student_name,r.phone??""].some(v=>v.toLowerCase().includes(search.toLowerCase()));
 });
 return <section className="space-y-4 rounded-[20px] border border-slate-200 bg-white p-5">
  <header className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-lg font-bold"><ClipboardList className="h-5 w-5 text-orange-600"/> Fila de comunicação financeira</h2><p className="text-xs text-slate-500">Preparação interna e histórico de rascunhos. Nenhuma mensagem é enviada.</p></div><button onClick={()=>setReload(n=>n+1)} disabled={loading||saving} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"><RefreshCw className="h-4 w-4"/> Atualizar fila</button></header>
  {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  <div className="grid grid-cols-2 gap-2 md:grid-cols-4">{[
   ["all","Carteira",rows.length],["ready","A preparar",rows.filter(r=>!r.reasons.length&&!r.draft_id).length],["review","Conferir",rows.filter(r=>r.reasons.length).length],["draft","Rascunhos válidos",rows.filter(r=>r.draft_id&&!r.reasons.length).length]
  ].map(([value,label,count])=><button key={value} onClick={()=>setFilter(String(value))} className={"rounded-xl border p-3 text-left "+(filter===value?"border-orange-400 bg-orange-50":"border-slate-200")}><span className="block text-xs text-slate-600">{label}</span><strong className="text-xl">{count}</strong></button>)}</div>
  <p className="text-xs text-slate-500">Formato do telefone não comprova titularidade ou autorização. Vencimento ausente não significa atraso. Confirme os dados antes de qualquer contato externo.</p>
  <input aria-label="Buscar na fila" placeholder="Buscar aluno ou telefone" value={search} onChange={e=>setSearch(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm md:w-80"/>
  {loading?<p className="text-sm text-slate-500">Carregando fila…</p>:<div className="max-h-[420px] overflow-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="sticky top-0 bg-slate-50"><tr>{["Aluno","Telefone","Moeda","Situação","Ação"].map(x=><th key={x} className="p-3 text-xs">{x}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.id} className="border-t"><td className="p-3">{r.student_name}</td><td className="p-3">{r.phone??"—"}</td><td className="p-3">{r.currency_code}</td><td className="p-3 text-xs">{r.reasons.length?r.reasons.join("; "):r.draft_id?"Rascunho salvo":"A preparar"}{!r.due_date&&<span className="block text-slate-400">Sem vencimento</span>}</td><td className="p-3">{r.draft_id||(!r.reasons.length&&canPrepare&&r.language)?<button className="rounded-lg border border-orange-200 px-3 py-2 text-xs font-semibold text-orange-700" disabled={saving} onClick={()=>{setSelected(r);}}>{r.draft_id?"Ver rascunho":"Preparar"}</button>:null}</td></tr>)}</tbody></table>{!visible.length&&<p className="p-4 text-sm text-slate-500">Nenhum registro neste filtro.</p>}</div>}
  {selected&&<div className="space-y-3 rounded-xl border border-orange-200 bg-orange-50 p-4"><h3 className="font-bold">{selected.student_name} — {selected.draft_id?"Rascunho salvo":"Preparar rascunho"}</h3><p className="text-xs">Idioma obrigatório: {languageLabel(language)}{selected.draft_id&&selected.draft_language!==language?" · Rascunho antigo: revisar idioma.":""}</p><p className="rounded-lg bg-white p-3 text-sm">{selected.draft_message??(language?neutralFinancialMessage(language):"Confirme o idioma na Central de Atendimento.")}</p>{selected.draft_at&&<p className="text-xs">Salvo em {new Date(selected.draft_at).toLocaleString("pt-BR")}</p>}<div className="flex gap-2">{!selected.draft_id&&canPrepare&&language&&<button disabled={saving} onClick={()=>void prepare()} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving?"Salvando…":"Salvar rascunho interno"}</button>}<button disabled={saving} onClick={()=>setSelected(null)} className="rounded-lg border bg-white px-4 py-2 text-sm">Fechar</button></div></div>}
 </section>;
}
