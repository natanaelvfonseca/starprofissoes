import * as React from "react";
import { CheckCircle2, CircleHelp, Loader2, MessageCircle, PauseCircle, QrCode, RefreshCw, ShieldAlert, Smartphone, WifiOff } from "lucide-react";

type Connection = {
  configured:boolean;
  hasSession:boolean;
  status:string;
  connected:boolean;
  phoneNumber:string|null;
  qrReady:boolean;
  messageSendingEnabled:boolean;
  inboundEnabled:boolean;
};
const labels:Record<string,string>={
  NOT_CONNECTED:"Sem conexão",
  UNAVAILABLE:"Serviço temporariamente indisponível",
  CONFIGURATION_ERROR:"Configuração inválida",
  STARTING:"Iniciando conexão",
  SCAN_QR_CODE:"Aguardando leitura do QR Code",
  WORKING:"WhatsApp conectado",
  STOPPED:"Conexão pausada",
  FAILED:"Falha na conexão",
};

export function SdrWhatsappConnection({unitId,canManage}:{
 unitId:string;canManage:boolean;
}) {
 const [connection,setConnection]=React.useState<Connection|null>(null);
 const [loading,setLoading]=React.useState(true);
 const [busy,setBusy]=React.useState(false);
 const [error,setError]=React.useState("");
 const [notice,setNotice]=React.useState("");
 const [qrVersion,setQrVersion]=React.useState(0);
 const [qrFailed,setQrFailed]=React.useState(false);
 const loadingRequest=React.useRef<AbortController|null>(null);
 const load=React.useCallback(async(signal?:AbortSignal)=>{
   if(!unitId||loadingRequest.current&&!loadingRequest.current.signal.aborted)return;
   const controller=new AbortController();loadingRequest.current=controller;
   const abort=()=>controller.abort();
   if(signal?.aborted)abort();else signal?.addEventListener("abort",abort,{once:true});
   try{
   const response=await fetch("/api/sdr/whatsapp-connection?unitId="+encodeURIComponent(unitId),{
     credentials:"same-origin",cache:"no-store",signal:controller.signal,
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.error??"Falha ao consultar o WhatsApp.");
   if(!controller.signal.aborted){setConnection(data as Connection);setError("");}
   }finally{signal?.removeEventListener("abort",abort);if(loadingRequest.current===controller)loadingRequest.current=null}
 },[unitId]);
 React.useEffect(()=>{
   if(!unitId)return;
   const ctrl=new AbortController();
   setLoading(true);
   setError("");
   setConnection(null);
   load(ctrl.signal).catch(e=>{if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:"Conexão indisponível.");})
     .finally(()=>{if(!ctrl.signal.aborted)setLoading(false);});
   return()=>ctrl.abort();
 },[unitId,load]);
 React.useEffect(()=>{
   if(!unitId||!connection?.configured)return;
   let mounted=true;
   const handle=window.setInterval(()=>{
     if(!mounted || busy || loadingRequest.current || document.visibilityState==="hidden")return;
     void load().then(()=>{setQrFailed(false);setQrVersion(v=>v+1);}).catch(()=>undefined);
   },12_000);
   return()=>{mounted=false;window.clearInterval(handle);};
 },[unitId,connection?.configured,load,busy]);
 const action=async(kind:"start"|"stop")=>{
   loadingRequest.current?.abort();
   setBusy(true);setError("");setNotice("");
   try {
     const response=await fetch("/api/sdr/whatsapp-connection",{
       method:"POST",credentials:"same-origin",
       headers:{"Content-Type":"application/json"},
       body:JSON.stringify({action:kind,unitId}),
     });
     const payload=await response.json().catch(()=>({}));
     if(!response.ok)throw new Error(payload.error??"Não foi possível concluir a solicitação.");
     setConnection(payload as Connection);setQrFailed(false);setQrVersion(v=>v+1);
     setNotice(kind==="start"?"Conexão iniciada. Se necessário, leia o QR Code pelo WhatsApp do celular.":"Conexão SDR desconectada.");
   } catch(e) {setError(e instanceof Error?e.message:"O serviço não respondeu.");}
   finally {setBusy(false);}
 };
 const status=connection?.status??"NOT_CONNECTED";
 const isReady=!!connection?.connected;
 const waiting=!!connection?.qrReady&&!isReady;
 const qrAvailable=waiting && status==="SCAN_QR_CODE";
 return <section className="overflow-hidden rounded-[22px] border border-[#E6E8EE] bg-white p-5 shadow-[0_12px_35px_-32px_rgba(32,34,39,.4)]">
  <div className="flex flex-wrap items-start justify-between gap-3">
   <div className="flex items-start gap-3">
    <span className="rounded-xl bg-[#FFF0E5] p-2.5 text-[#16006C]"><MessageCircle className="h-6 w-6"/></span>
    <div><h2 className="text-lg font-extrabold text-[#21242C]">WhatsApp SDR · Evolution API</h2>
      <p className="mt-1 text-xs text-slate-500">Conecte um número da escola por QR Code, com status em tempo real.</p></div>
   </div>
   {loading?<span className="rounded-full bg-slate-50 px-3 py-1 text-xs text-slate-500">Consultando…</span>:
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${isReady?"bg-emerald-50 text-emerald-700":waiting?"bg-orange-50 text-orange-700":"bg-slate-100 text-slate-600"}`}>
     <span className={`h-2 w-2 rounded-full ${isReady?"bg-emerald-500":waiting?"bg-orange-500":"bg-slate-400"}`}/>
     {labels[status]??status}
    </span>}
  </div>
  {error?<p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>:null}
  {notice?<p role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">{notice}</p>:null}
  {!loading&&!connection?<div className="mt-5 rounded-xl border border-orange-100 bg-orange-50/50 p-4">
    <p className="mb-3 text-xs text-slate-600">Não foi possível consultar a conexão. Verifique sua rede e tente novamente.</p>
    <button type="button" onClick={()=>{setLoading(true);void load().catch(e=>setError(e instanceof Error?e.message:"Conexão indisponível.")).finally(()=>setLoading(false));}} className="inline-flex items-center gap-2 rounded-xl bg-[#16006C] px-4 py-2.5 text-xs font-bold text-white"><RefreshCw className="h-4 w-4"/> Tentar novamente</button>
  </div>:null}
  {!loading&&connection?<div className="mt-5">
   {!connection.configured?<div className="flex items-start gap-3 rounded-xl border border-amber-100 bg-[#FFF8EE] p-4">
     <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"/>
     <div><p className="text-sm font-bold text-amber-900">Integração ainda não habilitada</p>
       <p className="mt-1 text-xs text-amber-800">A Evolution API da Star precisa estar configurada no servidor. Não exponha a chave no navegador.</p></div>
    </div>:<>
    {isReady?<div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
      <span className="rounded-xl bg-white p-3 text-emerald-700"><CheckCircle2 className="h-6 w-6"/></span>
      <div><p className="font-bold text-emerald-800">Número conectado</p><p className="text-sm text-slate-700">{connection.phoneNumber??"Número não informado pelo WhatsApp"}</p>
      <p className="mt-1 text-xs text-emerald-700">Sessão exclusiva do SDR desta unidade, separada do CRM e Financeiro.</p></div>
     </div>:
     <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(190px,260px)]">
      <div className="flex flex-col justify-center gap-3 rounded-xl bg-[#F8F9FA] p-4">
       <Smartphone className="h-7 w-7 text-[#16006C]"/>
       <p className="text-sm font-bold text-[#272934]">{waiting?"Leia o QR Code no seu celular":"Conecte um número exclusivo do SDR"}</p>
       <p className="text-xs leading-relaxed text-slate-600">No WhatsApp do celular, abra <strong>Aparelhos conectados → Conectar aparelho</strong> e aponte a câmera para o QR Code exibido aqui.</p>
       <p className="text-[11px] text-slate-400">O código é temporário e se renova automaticamente enquanto a conexão estiver pendente.</p>
       {!waiting?<div className="flex items-center gap-1.5 text-xs text-slate-500"><WifiOff className="h-4 w-4"/> Nenhum número conectado</div>:null}
      </div>
      <div className="flex min-h-[210px] items-center justify-center rounded-xl border border-dashed border-orange-200 bg-[#FFF9F4] p-3">
       {canManage&&qrAvailable&&!qrFailed?<img key={qrVersion} src={`/api/sdr/whatsapp-qr?unitId=${encodeURIComponent(unitId)}&v=${qrVersion}`} alt="QR Code para conectar o número WhatsApp SDR da Star" onError={()=>setQrFailed(true)} className="aspect-square max-h-[240px] w-full max-w-[240px] rounded-lg object-contain"/>:
        <div className="flex flex-col items-center gap-2 text-center text-xs text-slate-500"><QrCode className="h-12 w-12 text-[#FF9B60]"/>{!canManage?"Acesso ao QR Code restrito.":status==="STARTING"?"Preparando QR Code… Aguarde a atualização automática.":qrFailed?"Código temporariamente indisponível. Clique em Atualizar status.":"O QR Code aparecerá após iniciar a conexão."}</div>}
      </div>
     </div>}
    <div className="mt-4 flex flex-wrap items-center gap-2">
     {isReady&&<span className="text-xs text-slate-600">{connection.inboundEnabled?"Recebimento automático configurado":"Configurando recebimento automaticamente…"}</span>}
     {canManage&&!isReady?<button type="button" disabled={busy} onClick={()=>void action("start")} className="inline-flex items-center gap-2 rounded-xl bg-[#16006C] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#E95800] disabled:opacity-50">
       {busy?<Loader2 className="h-4 w-4 animate-spin"/>:<QrCode className="h-4 w-4"/>}
       {connection.hasSession?"Reiniciar conexão":"Gerar QR Code"}</button>:null}
     {canManage&&isReady?<button type="button" disabled={busy} onClick={()=>{if(window.confirm("Desconectar somente o WhatsApp SDR desta unidade?"))void action("stop");}} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">
       <PauseCircle className="h-4 w-4"/> Desconectar</button>:null}
     <button type="button" onClick={()=>{setQrFailed(false);setQrVersion(v=>v+1);void load().catch(e=>setError(e instanceof Error?e.message:"Conexão indisponível."));}} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600">
       <RefreshCw className="h-4 w-4"/> Atualizar status</button>
    </div>
   </>}
   <div className="mt-4 flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
     <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-[#16006C]"/>
     <p><strong>Canal exclusivo SDR.</strong> Use um número exclusivo do SDR. Ao conectar, o recebimento de mensagens dos contatos aprovados é configurado automaticamente. As campanhas iniciadas utilizam este canal para atendimento autônomo.</p>
   </div>
  </div>:null}
 </section>;
}
