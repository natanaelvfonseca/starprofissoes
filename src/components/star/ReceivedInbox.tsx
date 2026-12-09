import {InboxHumanControls} from "@/components/star/InboxHumanControls";
import {InboxFinancialContext} from "@/components/star/InboxFinancialContext";
import * as React from "react";
import {RefreshCw,MessageSquare,ArrowLeft,Search,Phone,UserRound,Clock3,PanelRightClose,PanelRightOpen,Paperclip,Check,CheckCheck} from "lucide-react";
import {Avatar,AvatarImage,AvatarFallback} from "@/components/ui/avatar";
import {contactLabel,initials} from "@/lib/star-contact-identity";
type Thread={chat_id:string;body:string;message_at:string;display_name:string|null;phone:string|null;has_avatar:boolean};
type Message={id:string;body:string;message_at:string;has_media:boolean;direction:"inbound"|"outbound";ack:number|null};
const endpoint="/api/star/received-inbox";
const urlFor=(unitId:string,chat?:string,extra?:string)=>endpoint+"?"+new URLSearchParams({unitId,...(chat?{chat}:{}),...(extra?{[extra]:"1"}:{})});
const clock=(v:string)=>new Date(v).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"});
const day=(v:string)=>new Date(v).toLocaleDateString("pt-BR");
const relative=(v:string)=>day(v)===day(new Date().toISOString())?clock(v):day(v);
// Growup InboxLayout mobile columns: one selection drives both panes.
export function mobileColumns(selected:boolean){return {list:selected?"hidden md:flex":"flex",chat:selected?"flex":"hidden md:flex"};}
function ContactAvatar({thread,unitId,large=false}:{thread:Thread;unitId:string;large?:boolean}){
 const label=contactLabel(thread);
 return <Avatar className={(large?"h-16 w-16":"h-11 w-11")+" shrink-0 border border-orange-100"}><AvatarImage src={thread.has_avatar?urlFor(unitId,thread.chat_id,"avatar"):undefined} alt={label}/><AvatarFallback className="bg-orange-100 text-orange-800 font-semibold">{thread.display_name?initials(label):<UserRound className="h-5 w-5"/>}</AvatarFallback></Avatar>;
}
export function ReceivedInbox({unitId}:{unitId:string}){
 const [threads,setThreads]=React.useState<Thread[]>([]);
 const [messages,setMessages]=React.useState<Message[]>([]);
 const [selected,setSelected]=React.useState<string|null>(null);
 const [error,setError]=React.useState("");
 const [configured,setConfigured]=React.useState<boolean|null>(null);
 const [revision,setRevision]=React.useState(0);
 const [search,setSearch]=React.useState("");
 const [loading,setLoading]=React.useState(true);
 const [details,setDetails]=React.useState(true);
 const end=React.useRef<HTMLDivElement>(null);
 const lastProfile=React.useRef(new Map<string,number>());
 const current=threads.find(t=>t.chat_id===selected);
 React.useEffect(()=>{
  const c=new AbortController();let running=false;
  async function load(){
   if(running||c.signal.aborted)return;running=true;
   try{
    const r=await fetch(urlFor(unitId,selected??undefined),{signal:c.signal,credentials:"same-origin",cache:"no-store"});
    const d=await r.json();if(!r.ok)throw Error(d.error??"Falha na consulta.");
    if(!c.signal.aborted){setThreads(d.threads);setMessages(d.messages);if(selected&&!d.threads.some((t:Thread)=>t.chat_id===selected))setSelected(null);setConfigured(d.configured);setError("");}
   }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Falha na consulta.");}
   finally{running=false;if(!c.signal.aborted)setLoading(false);}
  }
  void load();const t=window.setInterval(()=>{if(document.visibilityState==="visible")void load()},5000);
  return()=>{c.abort();window.clearInterval(t)};
 },[unitId,selected,revision]);
 // Background contact metadata lookup for existing chats, bounded to visible recent contacts.
 const targets=React.useMemo(()=>Array.from(new Set([...(selected?[selected]:[]),...threads.slice(0,5).map(t=>t.chat_id)])).join(","),[threads,selected]);
 React.useEffect(()=>{
  if(!targets)return;
  const c=new AbortController();
  const ids=targets.split(",").filter(id=>Date.now()-(lastProfile.current.get(id)??0)>600000);
  for(const id of ids)lastProfile.current.set(id,Date.now());
  void (async()=>{for(const id of ids){if(c.signal.aborted)break;try{await fetch(urlFor(unitId,id,"profile"),{credentials:"same-origin",cache:"no-store",signal:c.signal});}catch{}}})();
  return()=>c.abort();
 },[unitId,targets]);
 React.useEffect(()=>{end.current?.scrollIntoView({block:"nearest"});},[selected,messages.length]);
 const columns=mobileColumns(!!selected);
 const visible=threads.filter(t=>[contactLabel(t),t.phone??"",t.body].some(v=>v.toLowerCase().includes(search.trim().toLowerCase())));
 return <section className="flex h-[calc(100dvh-150px)] min-h-[440px] max-h-[900px] flex-col overflow-hidden rounded-2xl border bg-white shadow-sm">
 {error&&<p role="alert" className="border-b bg-red-50 p-3 text-sm text-red-700">{error}</p>}
 <div className="flex min-h-0 flex-1">
 <aside className={columns.list+" min-h-0 w-full min-w-0 shrink-0 flex-col border-r md:w-[310px] lg:w-[340px]"}>
 <div className="border-b p-4"><div className="mb-3 flex items-center justify-between"><h2 className="font-bold text-slate-800">Conversas <span className="ml-1 text-xs font-normal text-slate-500">{threads.length}</span></h2><button aria-label="Atualizar conversas" title="Atualizar" onClick={()=>setRevision(v=>v+1)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><RefreshCw className="h-4 w-4"/></button></div><label className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2"><Search className="h-4 w-4 text-slate-400"/><input aria-label="Buscar conversa" placeholder="Buscar nome, telefone ou mensagem" value={search} onChange={e=>setSearch(e.target.value)} className="w-full min-w-0 bg-transparent text-xs outline-none"/></label></div>
 <div className="min-h-0 flex-1 overflow-y-auto">{!visible.length&&<p className="p-5 text-sm text-slate-500">{loading?"Carregando conversas…":search?"Nenhuma conversa encontrada.":"Nenhuma conversa registrada."}</p>}
 {visible.map(t=><button key={t.chat_id} onClick={()=>{if(selected!==t.chat_id){setMessages([]);setSelected(t.chat_id)}}} className={"flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left transition hover:bg-orange-50 "+(selected===t.chat_id?"border-l-4 border-l-orange-500 bg-orange-50":"border-l-4 border-l-transparent")}><ContactAvatar thread={t} unitId={unitId}/><span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold text-slate-800">{contactLabel(t)}</span><span className="shrink-0 text-[10px] text-slate-400">{relative(t.message_at)}</span></span><span className="mt-1 block truncate text-xs text-slate-500">{t.body}</span></span></button>)}</div>
 <div className="flex items-center gap-2 border-t px-4 py-3 text-xs text-slate-500"><span className={"h-2 w-2 rounded-full "+(configured?"bg-emerald-500":"bg-slate-400")}/>{configured?"Canal de cobrança":"Canal aguardando configuração"}</div>
 </aside>
 <main className={columns.chat+" min-w-0 flex-1 flex-col bg-[#F5F6F8]"}>
 {selected?<><header className="flex shrink-0 items-center gap-3 border-b bg-white px-4 py-3"><button onClick={()=>setSelected(null)} className="rounded-lg p-2 md:hidden" aria-label="Voltar"><ArrowLeft className="h-5 w-5"/></button>{current&&<ContactAvatar thread={current} unitId={unitId}/>}<div className="min-w-0 flex-1"><p className="truncate font-semibold text-slate-800">{current?contactLabel(current):"Contato"}</p><p className="truncate text-xs text-slate-500">{current?.phone??"WhatsApp"}</p></div><button title="Dados do contato" aria-label="Dados do contato" onClick={()=>setDetails(v=>!v)} className="hidden rounded-lg border p-2 text-slate-500 lg:block">{details?<PanelRightClose className="h-4 w-4"/>:<PanelRightOpen className="h-4 w-4"/>}</button></header>
 <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
 {messages.map((m,i)=><React.Fragment key={m.id}>{(i===0||day(messages[i-1].message_at)!==day(m.message_at))&&<div className="my-4 flex justify-center"><span className="rounded-full border bg-white px-3 py-1 text-[11px] text-slate-500">{day(m.message_at)}</span></div>}<div style={{display:"flex",width:"100%",justifyContent:m.direction==="outbound"?"flex-end":"flex-start"}} className="mb-2"><div style={{maxWidth:"85%",width:"fit-content",background:m.direction==="outbound"?"#dcfce7":"#ffffff",borderColor:m.direction==="outbound"?"#bbf7d0":"#e2e8f0"}} className="rounded-2xl border px-3.5 py-2 shadow-sm"><p className="mb-1 text-[10px] font-semibold text-slate-500">{m.direction==="outbound"?"Star · enviada":"Contato · recebida"}</p><p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{m.body}</p>{m.has_media&&<p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><Paperclip className="h-3 w-3"/> Anexo não importado</p>}<p className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-400">{clock(m.message_at)}{m.direction==="outbound"&&(m.ack!==null&&m.ack>=2?<CheckCheck className={"h-3.5 w-3.5 "+(m.ack>=3?"text-blue-600":"text-slate-500")} aria-label={m.ack>=3?"Lida":"Entregue"}/>:m.ack===1?<Check className="h-3.5 w-3.5" aria-label="Aceita pelo servidor"/>:<span>Envio a conferir</span>)}</p></div></div></React.Fragment>)}
 <div ref={end}/></div><InboxHumanControls key={unitId+":"+selected} unitId={unitId} chat={selected} onSent={()=>setRevision(v=>v+1)}/></>:<div className="m-auto p-8 text-center text-slate-400"><MessageSquare className="mx-auto mb-3 h-12 w-12 text-slate-300"/><p className="font-semibold text-slate-600">Selecione uma conversa</p><p className="mt-1 text-sm">Consulte as mensagens enviadas e recebidas pelo WhatsApp.</p></div>}
 </main>
 {selected&&current&&details&&<aside className="hidden w-[260px] shrink-0 overflow-y-auto border-l bg-white lg:block xl:w-[290px]"><div className="border-b px-4 py-4"><h3 className="font-semibold text-sm text-slate-800">Dados do contato</h3></div><div className="flex flex-col items-center gap-2 border-b p-5 text-center"><ContactAvatar thread={current} unitId={unitId} large/><p className="break-words text-sm font-bold">{contactLabel(current)}</p><p className="text-xs text-slate-500">{current.phone??"Número ainda não informado pelo WhatsApp"}</p></div><dl className="space-y-5 p-4 text-sm"><div><dt className="flex items-center gap-2 text-xs text-slate-500"><UserRound className="h-4 w-4"/> Nome do WhatsApp</dt><dd className="mt-1 break-words font-medium">{current.display_name??"Não informado"}</dd></div><div><dt className="flex items-center gap-2 text-xs text-slate-500"><Phone className="h-4 w-4"/> Telefone</dt><dd className="mt-1 font-medium">{current.phone??"Aguardando identificação"}</dd></div><div><dt className="flex items-center gap-2 text-xs text-slate-500"><Clock3 className="h-4 w-4"/> Última mensagem</dt><dd className="mt-1 font-medium">{day(current.message_at)} às {clock(current.message_at)}</dd></div></dl><InboxFinancialContext key={unitId+":"+current.chat_id} unitId={unitId} chat={current.chat_id}/></aside>}
 </div></section>;
}
