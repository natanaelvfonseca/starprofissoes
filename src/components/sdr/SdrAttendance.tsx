import * as React from "react";
import {Link} from "@tanstack/react-router";
import {Bot,MessageCircle,CalendarClock,RefreshCw,BookOpen} from "lucide-react";
import {Card,CardHeader,CardTitle,CardDescription,CardContent} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Textarea} from "@/components/ui/textarea";
import {Label} from "@/components/ui/label";
import {sdrDraftActionLabels} from "@/lib/sdr-attendance";
import type {SdrDecision} from "@/lib/sdr-intelligence";
import {SDR_STATE_LABELS,type SdrState} from "@/lib/sdr";
type Item={human_paused:boolean;dispatch_state:string|null;worker_needs_review:boolean;worker_attempts:number;next_attempt_at:string|null;id:string;kind:"activation"|"followup"|"inbound";due_at:string;campaign_id:string;campaign_name:string;contact_id:string;full_name:string;phone:string;summary:string;member_state:SdrState;course_name:string;class_date:string;draft_status:string;decision:SdrDecision|null;context_message:string|null;inbound_message:string|null;source_refs:Array<{id:string;title:string;version:number}>|null};
type Data={items:Item[];total:number;page:number;modelConfigured:boolean;dispatchEnabled:false;systemLocked:boolean};
const statuses:Record<string,string>={none:"Sem proposta",pending:"Em processamento",complete:"Proposta pronta",failed:"Revisão não concluída",stale:"Memória atualizada; gere nova proposta"};
const interests={unknown:"Não identificado",low:"Baixo",medium:"Médio",high:"Alto"};
const date=(v:string)=>new Date(v).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"});
async function api<T>(url:string,init?:RequestInit):Promise<T>{const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...init});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"Falha na operação.");return d}
export function SdrAssistedReview({unitId}:{unitId:string}){
 const [data,setData]=React.useState<Data|null>(null),[page,setPage]=React.useState(1),[selected,setSelected]=React.useState(""),[revision,setRevision]=React.useState(0),[busy,setBusy]=React.useState(false),[error,setError]=React.useState("");
 const url="/api/sdr/attendance?unitId="+encodeURIComponent(unitId)+"&page="+page;
 React.useEffect(()=>{const c=new AbortController();api<Data>(url,{signal:c.signal}).then(d=>{if(!c.signal.aborted){setData(d);setSelected(id=>d.items.some(x=>x.id===id)?id:d.items[0]?.id??"")}}).catch(e=>{if(!c.signal.aborted)setError(e.message)});return()=>c.abort()},[url,revision]);
 const item=data?.items.find(x=>x.id===selected);
 const [notice,setNotice]=React.useState("");
 async function retry(item:Item){
  if(busy)return;setBusy(true);setError("");setNotice("");
  try{await api("/api/sdr/operations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({unitId,action:"retryJob",campaignId:item.campaign_id,contactId:item.contact_id,jobId:item.id,requestId:crypto.randomUUID()})});setNotice("Tarefa devolvida à fila. A IA gerará uma nova resposta dentro dos limites operacionais.")}catch(e){setError(e instanceof Error?e.message:"Falha na recuperação.")}finally{setBusy(false);setRevision(v=>v+1)}
 }
 async function draft(jobId:string,message:string,requestId:string){
 if(busy)return;
 setBusy(true);setError("");
 try{await api("/api/sdr/attendance",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({unitId,jobId,requestId,message,reviewed:true})})}
 catch(e){setError(e instanceof Error?e.message:"Falha na revisão.");throw e}
 finally{setBusy(false);setRevision(v=>v+1)}
 }
 return <div className="space-y-4">
 <Card><CardHeader><CardTitle className="flex items-center gap-2"><MessageCircle className="size-5"/> Atendimento assistido</CardTitle><CardDescription>Propostas da IA para as tarefas que já passaram pela revisão de elegibilidade. As mensagens recebidas são vinculadas aos contatos aprovados. Campanhas iniciadas são processadas pelo motor autônomo; pause a IA do contato para assumir manualmente. Registre o atendimento efetivamente realizado no menu Campanhas.</CardDescription></CardHeader><CardContent className="flex flex-wrap gap-2 items-center"><Badge variant="outline">{data?.modelConfigured?"Chave de IA configurada":"Chave de IA não confirmada"}</Badge><Badge variant="outline">{data?.systemLocked?"Unidade restrita":"Revisão de atendimento"}</Badge><Button variant="outline" size="sm" disabled={busy} onClick={()=>{setError("");setRevision(v=>v+1)}}><RefreshCw className="size-4"/> Atualizar</Button><Button asChild variant="outline" size="sm"><Link to="/sdr-campanhas">Campanhas e fila</Link></Button></CardContent></Card>
 {notice&&<p role="status" className="text-sm text-muted-foreground">{notice}</p>}
 {error&&<p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{error}</p>}
 <div className="grid gap-4 lg:grid-cols-[minmax(250px,1fr)_minmax(0,2fr)]"><Card><CardHeader><CardTitle className="text-base">Tarefas em revisão</CardTitle><CardDescription>{data?data.total+" tarefas elegíveis para revisão inicial":"Carregando…"}</CardDescription></CardHeader><CardContent className="space-y-2">{data?.items.map(x=><button key={x.id} type="button" disabled={busy} onClick={()=>setSelected(x.id)} className={"w-full text-left rounded-lg border p-3 hover:bg-muted/30 "+(x.id===selected?"border-primary bg-primary/5":"")}><p className="font-medium text-sm">{x.full_name}</p><p className="text-xs text-muted-foreground">{x.campaign_name} · {x.kind==="activation"?"Ativação":x.kind==="inbound"?"Mensagem recebida":"Follow-up"}</p><p className="text-xs mt-2">{x.worker_needs_review?"Revisão humana necessária":statuses[x.draft_status]??x.draft_status}</p></button>)}
 {data&&!data.items.length&&<p className="text-sm text-muted-foreground">Nenhuma tarefa pronta. Prepare as tarefas vencidas de uma campanha ativa.</p>}
 <div className="flex items-center justify-between gap-2"><Button variant="outline" size="sm" disabled={page<=1||busy} onClick={()=>setPage(p=>p-1)}>Anterior</Button><span className="text-xs">{page}</span><Button variant="outline" size="sm" disabled={!data||page*20>=data.total||busy} onClick={()=>setPage(p=>p+1)}>Próxima</Button></div></CardContent></Card>
 {item?<Review key={item.id} item={item} busy={busy} locked={!!data?.systemLocked} generate={draft} retry={()=>void retry(item)}/>:<Card><CardContent className="p-8 text-sm text-muted-foreground">Selecione uma tarefa para consultar a memória e preparar uma proposta.</CardContent></Card>}</div>
 </div>
}
function Review({item,busy,locked,generate,retry}:{item:Item;busy:boolean;locked:boolean;retry:()=>void;generate:(jobId:string,message:string,requestId:string)=>Promise<void>}){
 const [message,setMessage]=React.useState(""),[confirm,setConfirm]=React.useState(false);
 const id=React.useRef("");
 return <Card><CardHeader><CardTitle>{item.full_name}</CardTitle><CardDescription>{item.phone} · {item.course_name} · {item.class_date} · {SDR_STATE_LABELS[item.member_state]}</CardDescription></CardHeader><CardContent className="space-y-4">
 {item.worker_needs_review&&!item.dispatch_state&&!item.human_paused&&<Button variant="outline" disabled={busy||locked} onClick={retry}><RefreshCw className="size-4"/> Recuperar tarefa</Button>}
 {item.worker_needs_review&&<p className="rounded-lg border border-amber-300 p-3 text-sm">A IA suspendeu esta tarefa após {item.worker_attempts} falhas. Consulte o histórico e assuma o contato se necessário.</p>}
 <div className="rounded-lg bg-muted/40 p-3 text-sm"><p className="font-semibold">Memória operacional</p><p className="mt-1 whitespace-pre-wrap">{item.summary||"Sem histórico registrado."}</p><p className="mt-2 text-xs text-muted-foreground"><CalendarClock className="inline size-3"/> Tarefa prevista: {date(item.due_at)}</p></div>
 {item.inbound_message&&<div className="rounded-lg border p-3 text-sm"><p className="font-semibold">Última mensagem recebida no WhatsApp</p><p className="mt-1 whitespace-pre-wrap">{item.inbound_message}</p><Button type="button" size="sm" variant="outline" className="mt-2" onClick={()=>{setMessage(item.inbound_message??"");id.current="";setConfirm(false)}}>Usar como contexto</Button></div>}
 <form className="space-y-3" onSubmit={e=>{e.preventDefault();if(!confirm||busy||locked)return;id.current||=crypto.randomUUID();void generate(item.id,message,id.current).then(()=>{id.current="";setMessage("");setConfirm(false)}).catch(()=>{id.current=""})}}>
 <div><Label htmlFor="sdr-review-context">Contexto recebido (opcional)</Label><Textarea id="sdr-review-context" value={message} maxLength={1500} rows={4} onChange={e=>{setMessage(e.target.value);id.current="";setConfirm(false)}} placeholder="Resuma a resposta ou necessidade do interessado, sem nome, telefone, documentos ou dados sensíveis. Deixe vazio para preparar uma ativação ou retorno."/></div>
 <label className="flex items-start gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/><span>Revisei o contexto e a memória para evitar dados pessoais desnecessários. Autorizo a consulta ao provedor de IA para gerar apenas uma proposta interna.</span></label>
 <Button disabled={busy||locked||!confirm}><Bot className="size-4"/> {busy?"Preparando…":"Gerar proposta de resposta"}</Button>
 </form>
 <div className="border-t pt-4"><p className="font-medium text-sm">{statuses[item.draft_status]??item.draft_status}</p>{item.decision&&<div className="mt-3 space-y-3"><p className="rounded-xl border bg-background p-4 whitespace-pre-wrap text-sm">{item.decision.reply}</p><div className="flex flex-wrap gap-2"><Badge variant="secondary">{sdrDraftActionLabels[item.decision.action]}</Badge><Badge variant="outline">Interesse: {interests[item.decision.interest]}</Badge>{item.decision.nextFollowupHours!==null&&<Badge variant="outline">Retorno sugerido: {item.decision.nextFollowupHours} h</Badge>}</div><div className="rounded-lg bg-muted/40 p-3"><p className="text-xs font-semibold">Resumo proposto (não aplicado)</p><p className="mt-1 text-sm">{item.decision.summary}</p></div>{item.decision.evidence.length>0&&<p className="text-xs text-muted-foreground"><BookOpen className="inline size-3"/> Fontes indicadas pela IA: {item.source_refs?.filter(s=>item.decision!.evidence.includes(s.id)).map(s=>s.title+" v"+s.version).join(", ")}</p>}<p className="text-xs text-muted-foreground">Revise a proposta. Para registrar um retorno, qualificação ou solicitação de não contato, utilize a campanha correspondente. Nenhuma ação foi executada.</p><Button variant="outline" asChild><Link to="/sdr-campanhas">Registrar ação na campanha</Link></Button></div>}</div>
 </CardContent></Card>
}
