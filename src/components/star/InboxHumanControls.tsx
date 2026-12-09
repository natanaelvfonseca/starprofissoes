import * as React from "react";
import {Pause,Play,UserRound,Send} from "lucide-react";
type Control={paused:boolean;ownerName:string|null;mine:boolean;canReply:boolean;blocked:boolean};
const endpoint="/api/star/received-inbox";
export function InboxHumanControls({unitId,chat,onSent}:{unitId:string;chat:string;onSent:()=>void}){
 const [control,setControl]=React.useState<Control|null>(null),[busy,setBusy]=React.useState(false),[text,setText]=React.useState(""),[feedback,setFeedback]=React.useState("");
 const request=React.useRef<string|null>(null);
 const locked=React.useRef(false);
 React.useEffect(()=>{
  const c=new AbortController();
  async function load(){try{const r=await fetch(endpoint+"?"+new URLSearchParams({unitId,chat,control:"1"}),{credentials:"same-origin",cache:"no-store",signal:c.signal});if(r.ok&&!c.signal.aborted){const d=await r.json();if(!c.signal.aborted)setControl(d);}}catch{}}
  void load();const timer=window.setInterval(()=>void load(),5000);return()=>{c.abort();window.clearInterval(timer)};
 },[unitId,chat]);
 async function action(action:string){
  if(locked.current)return;
  if(action==="manual_reply"&&(!control?.mine||!control.canReply||!text.trim()||request.current))return;
  locked.current=true;setBusy(true);setFeedback("");
  const id=action==="manual_reply"?crypto.randomUUID():null;
  if(id)request.current=id;
  try{
   const r=await fetch(endpoint,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({unitId,chat,action,...(id?{requestId:id,body:text}: {})})});
   if(!r.ok)throw Error();
   const d=await r.json();
   if(id){
    if(d.state==="accepted"){setText("");request.current=null;setFeedback("Aceita pelo WhatsApp; aguardando histórico e entrega.");onSent();}
    else if(["blocked","invalid","assume_required","conflict"].includes(d.state)){request.current=null;setFeedback("Envio bloqueado. Confira o contato e a atribuição.");}
    else setFeedback("Envio não confirmado. Confira o histórico antes de outra tentativa.");
   }else{setControl(d);setFeedback("");}
  }catch{setFeedback(id?"Envio não confirmado. Não repita sem conferir o histórico.":"Não foi possível confirmar a operação.");}
  finally{locked.current=false;setBusy(false);}
 }
 if(!control)return null;
 const disabled=busy||!control.mine||!control.canReply||!!request.current;
 return <div className="shrink-0 border-t bg-white p-3 space-y-2">
 <div className="flex flex-wrap items-center gap-2 text-xs"><span className="mr-auto font-semibold text-slate-700">{control.ownerName?"Atendente: "+control.ownerName:control.paused?"IA pausada":"Sem pausa manual"}</span>
 {!control.mine&&<button disabled={busy} onClick={()=>void action("assume")} className="flex items-center gap-1 rounded-md border bg-slate-50 px-2 py-1"><UserRound className="h-3.5 w-3.5"/> Assumir atendimento</button>}
 {!control.paused?<button disabled={busy} onClick={()=>void action("pause")} className="flex items-center gap-1 rounded-md border px-2 py-1"><Pause className="h-3.5 w-3.5"/> Pausar IA</button>:<button disabled={busy} onClick={()=>void action("resume")} className="flex items-center gap-1 rounded-md border px-2 py-1"><Play className="h-3.5 w-3.5"/> Liberar IA</button>}
 </div>
 <div className="flex items-end gap-2"><textarea aria-label="Mensagem manual" placeholder={control.blocked?"Contato exige revisão":!control.mine?"Assuma o atendimento para responder":"Escreva uma mensagem…"} value={text} maxLength={3000} disabled={disabled} rows={2} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(!disabled)void action("manual_reply");}}} className="min-w-0 flex-1 resize-none rounded-lg border p-2 text-sm disabled:bg-slate-50"/><button aria-label="Enviar mensagem" disabled={disabled||!text.trim()} onClick={()=>void action("manual_reply")} className="rounded-lg bg-orange-600 p-3 text-white disabled:opacity-40"><Send className="h-4 w-4"/></button></div>
 {feedback&&<p role="status" className="text-xs text-slate-600">{feedback}</p>}
 </div>;
}
