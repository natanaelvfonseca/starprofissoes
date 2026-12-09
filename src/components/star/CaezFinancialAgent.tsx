import * as React from "react";
import {Card,CardContent,CardHeader,CardTitle,CardDescription} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Bot,MessageCircle,ShieldCheck,Square} from "lucide-react";
import {Link} from "@tanstack/react-router";
type State={configured:boolean;channelReady:boolean;eligible:boolean;reason:string|null;phone:string|null;preview:string;agent:null|{state:string;reason:string|null;identityVerified:boolean}};
const labels:Record<string,string>={attempting:"Enviando",active:"Atendimento ativo",stopped:"Interrompido",handoff:"Revisão humana",unconfirmed:"Envio não confirmado"};
export function CaezFinancialAgent({unitId,studentId}:{unitId:string;studentId:string}){
 const [state,setState]=React.useState<State|null>(null),[error,setError]=React.useState(""),[busy,setBusy]=React.useState(false),[confirmed,setConfirmed]=React.useState(false),[verified,setVerified]=React.useState(false);
 React.useEffect(()=>{
  const c=new AbortController();const load=async()=>{try{const r=await fetch("/api/financeiro/caez-agent?"+new URLSearchParams({unit_id:unitId,student_id:studentId}),{signal:c.signal,credentials:"same-origin",cache:"no-store"});if(!r.ok)throw Error("Não foi possível consultar a IA financeira.");const d=await r.json();if(!c.signal.aborted){setState(d);setError("");}}catch(e){if(!c.signal.aborted)setError("Não foi possível consultar a IA financeira.");}};
  void load();const timer=setInterval(()=>void load(),10000);return()=>{c.abort();clearInterval(timer);};
 },[unitId,studentId]);
 async function act(action:"start"|"stop"|"verify"){
  setBusy(true);setError("");
  try{const r=await fetch("/api/financeiro/caez-agent",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({unit_id:unitId,student_id:studentId,action,confirmed:true,phone:state?.phone})});const d=await r.json();if(!r.ok)throw Error(d.error);setState(d);setConfirmed(false);setVerified(false);}
  catch(e){setError(e instanceof Error?e.message:"Operação não confirmada.");}finally{setBusy(false);}
 }
 return <Card><CardHeader><CardTitle className="flex gap-2 items-center"><Bot className="h-5 w-5"/> IA de cobrança · CAEZ</CardTitle><CardDescription>Abordagem individual autorizada e atendimento pelo WhatsApp financeiro da unidade.</CardDescription></CardHeader><CardContent className="space-y-3">
 {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
 {!state?<p className="text-sm text-muted-foreground">Consultando disponibilidade…</p>:<>
 {!state.configured&&<p className="text-sm text-amber-700">Modelo de IA ainda não habilitado.</p>}
 {!state.channelReady&&<Button asChild variant="outline"><Link to="/financeiro-conexoes">Conectar WhatsApp financeiro</Link></Button>}
 {state.reason&&<p className="text-sm text-amber-700">{state.reason}</p>}
 {state.agent?<><Badge variant="outline">{labels[state.agent.state]??state.agent.state}</Badge><p className="text-sm text-muted-foreground">{state.agent.reason}</p>
 <Button asChild variant="outline"><Link to="/financeiro-atendimento"><MessageCircle/> Abrir atendimento</Link></Button>
 {state.agent.state==="active"&&<div className="space-y-3"><Button disabled={busy} variant="destructive" onClick={()=>void act("stop")}><Square/> Interromper IA</Button>
 {!state.agent.identityVerified&&<div className="space-y-2"><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Confirmei a identidade do responsável por meio autorizado, sem solicitar documentos no WhatsApp.</label><Button variant="outline" disabled={!verified||busy} onClick={()=>void act("verify")}><ShieldCheck/> Confirmar responsável</Button></div>}</div>}</>:<>
 <p className="text-sm font-medium">Telefone: {state.phone?"+"+state.phone:"Não confirmado"}</p>
 <div className="rounded-lg border bg-muted/30 p-3 text-sm">{state.preview}</div>
 <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> Confirmei que este é o contato correto e que a escola tem autorização para abordá-lo pelo WhatsApp.</label>
 <Button disabled={busy||!confirmed||!state.configured||!state.channelReady||!state.eligible} onClick={()=>void act("start")}><MessageCircle/> Iniciar abordagem com IA</Button></>}
 </>}
 </CardContent></Card>
}
