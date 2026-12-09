import * as React from "react";
import { CheckCircle2, CircleHelp, CloudDownload, FileSpreadsheet, Link2, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react";

type Settings = {
  configured:boolean; credentialsReady:boolean; serviceAccountEmail:string|null;
  spreadsheetId:string|null; range:string; active:boolean; status:string;
  lastSyncedAt:string|null; lastSuccessAt:string|null; lastError:string|null;
};
export function GoogleSheetsSettings({unitId,canConfigure,onImported}:{
  unitId:string; canConfigure:boolean; onImported:()=>void;
}) {
  const [settings,setSettings]=React.useState<Settings|null>(null);
  const [link,setLink]=React.useState("");
  const [range,setRange]=React.useState("A1:AZ10000");
  const [loading,setLoading]=React.useState(true);
  const [saving,setSaving]=React.useState(false);
  const [syncing,setSyncing]=React.useState(false);
  const [error,setError]=React.useState("");
  const [message,setMessage]=React.useState("");
  const [editing,setEditing]=React.useState(false);
  const load=React.useCallback(async(signal?:AbortSignal)=>{
    const res=await fetch("/api/star/sheets?unitId="+encodeURIComponent(unitId),{
      credentials:"same-origin",cache:"no-store",signal
    });
    const body=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(body.error??"Não foi possível carregar o conector.");
    setSettings(body);
    setRange(body.range??"A1:AZ10000");
    setLink(body.spreadsheetId? "https://docs.google.com/spreadsheets/d/"+body.spreadsheetId+"/edit":"");
  },[unitId]);
  React.useEffect(()=>{
    if(!unitId)return;
    const controller=new AbortController();
    setLoading(true);
    load(controller.signal).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Erro de conexão.");})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[unitId,load]);
  const post=async(payload:Record<string,unknown>)=>{
    const res=await fetch("/api/star/sheets",{
      method:"POST",credentials:"same-origin",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({unitId,...payload})
    });
    const result=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(result.error??"Não foi possível executar a ação.");
    return result;
  };
  const save=async(e:React.FormEvent)=>{
    e.preventDefault();setSaving(true);setError("");setMessage("");
    try{
      await post({action:"configure",sheetUrl:link,range});
      await load();setMessage("Configuração salva. Agora verifique o compartilhamento e sincronize.");
      setEditing(false);
    }catch(err){setError(err instanceof Error?err.message:"Erro ao salvar.");}
    finally{setSaving(false);}
  };
  const sync=async()=>{
    setSyncing(true);setError("");setMessage("");
    try {
      const result=await post({action:"sync"});
      await load();onImported();
      setMessage("Sincronização concluída: "+result.result.applied+" contatos na carteira; "+(result.result.amountToReview??0)+" valor(es) a conferir, "+(result.result.currencyToReview??0)+" moeda(s) a confirmar e "+(result.result.invalid??0)+" linha(s) inválida(s). Nenhum vencimento foi inventado.");
    }catch(err){setError(err instanceof Error?err.message:"Erro na sincronização.");await load().catch(()=>undefined);}
    finally{setSyncing(false);}
  };
  const fmt=(date:string|null)=>date?new Date(date).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}):"Nunca";
  return <section className="overflow-hidden rounded-[22px] border border-[#E6E8ED] bg-white p-5 shadow-[0_12px_35px_-32px_rgba(32,34,39,.45)]">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="rounded-xl bg-orange-50 p-2.5 text-[#16006C]"><FileSpreadsheet className="h-6 w-6"/></span>
        <div><h2 className="text-lg font-extrabold text-[#21242C]">Google Sheets</h2><p className="mt-1 text-xs text-slate-500">Integração privada com a carteira de inadimplentes.</p></div>
      </div>
      {settings?.configured?<span className="inline-flex items-center gap-1 rounded-full border border-orange-100 bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-700"><CheckCircle2 className="h-3 w-3"/> Planilha cadastrada</span>:null}
    </div>
    {loading?<p className="mt-5 text-sm text-slate-400">Consultando integração…</p>:null}
    {error?<p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>:null}
    {message?<p role="status" className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3 text-xs text-green-800">{message}</p>:null}
    {settings?<div className="mt-4 space-y-4">
      <div className="grid gap-3 text-xs sm:grid-cols-2">
        <div className="rounded-xl bg-[#F8F9FA] p-3"><span className="block text-slate-500">Última sincronização concluída</span><strong className="mt-1 block text-[#252733]">{fmt(settings.lastSuccessAt)}</strong></div>
        <div className="rounded-xl bg-[#F8F9FA] p-3"><span className="block text-slate-500">Conta de serviço Google</span><strong className={`mt-1 block ${settings.credentialsReady?"text-green-700":"text-amber-700"}`}>{settings.credentialsReady?"Credenciais configuradas":"Aguardando credenciais"}</strong></div>
      </div>
      {settings.lastError?<p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{settings.lastError}</p>:null}
      {settings.serviceAccountEmail?<div className="rounded-xl border border-orange-100 bg-[#FFF8F2] p-3 text-xs">
        <p className="flex items-center gap-1.5 font-bold text-orange-900"><ShieldCheck className="h-4 w-4"/> Compartilhe a planilha somente como Leitor com:</p>
        <p className="mt-1 break-all font-mono text-orange-800">{settings.serviceAccountEmail}</p>
        <button type="button" onClick={()=>navigator.clipboard.writeText(settings.serviceAccountEmail!)} className="mt-2 text-xs font-semibold text-[#E65E00] hover:underline">Copiar e-mail</button>
      </div>:<p className="flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50 p-3 text-xs text-amber-800"><LockKeyhole className="mt-0.5 h-4 w-4 shrink-0"/> O administrador precisa definir STAR_FINANCIAL_GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON_BASE64 no ambiente do EasyPanel; não coloque o arquivo de credenciais no GitHub ou na planilha.</p>}
      {canConfigure&&(!settings.configured||editing)?<form onSubmit={save} className="space-y-3 rounded-xl border border-slate-200 bg-[#FAFBFC] p-4">
        <label className="block text-xs font-semibold text-[#292C35]">Link privado do Google Sheets
          <input required value={link} onChange={e=>setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/.../edit" className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-400"/>
        </label>
        <label className="block text-xs font-semibold text-[#292C35]">Intervalo / aba
          <input required value={range} onChange={e=>setRange(e.target.value)} placeholder="'Inadimplentes'!A1:AZ10000" className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-400"/>
        </label>
        <div className="flex flex-wrap gap-2"><button type="submit" disabled={saving} className="rounded-lg bg-[#16006C] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60">{saving?"Salvando…":"Salvar conexão"}</button>{editing?<button type="button" onClick={()=>setEditing(false)} className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-semibold">Cancelar</button>:null}</div>
      </form>:null}
      {settings.configured?<div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
        <div className="flex items-center gap-2 text-xs text-slate-500"><CloudDownload className="h-4 w-4"/> A planilha é somente lida; nenhum dado será alterado no Google.</div>
        <div className="flex items-center gap-2">
          {canConfigure?<button type="button" onClick={()=>setEditing(v=>!v)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600"><Link2 className="mr-1 inline h-3.5 w-3.5"/> Alterar</button>:null}
          {canConfigure?<button type="button" onClick={sync} disabled={!settings.credentialsReady||syncing||saving} className="inline-flex items-center gap-2 rounded-lg bg-[#16006C] px-4 py-2 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${syncing?"animate-spin":""}`}/>{syncing?"Sincronizando…":"Sincronizar agora"}</button>:null}
        </div>
      </div>:null}
      <p className="flex items-start gap-2 text-xs text-slate-400"><CircleHelp className="h-3.5 w-3.5 shrink-0"/> Para dados financeiros e CPFs, mantenha a planilha privada. A conexão CAEZ será uma fonte adicional com conciliação antes da substituição.</p>
    </div>:null}
  </section>;
}
