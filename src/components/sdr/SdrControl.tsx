import * as React from "react";
import {Card,CardContent,CardHeader,CardTitle,CardDescription} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Badge} from "@/components/ui/badge";
import {Pause,Play,Save,RefreshCw} from "lucide-react";
import {sdrControlInput,type SdrControl as Settings} from "@/lib/sdr-control";
import {SdrMetrics} from "@/components/sdr/SdrMetrics";
type Data={settings:Settings;revision:number;updatedAt:string|null;limits:Settings;canManage:boolean;history:Array<{revision:number;settings:Settings;created_at:string;actor_name:string|null}>};
const days=["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"];
const date=(v:string|null)=>v?new Date(v).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}):"Configuração padrão";
const hour=(v:number)=>String(v).padStart(2,"0")+":00";
async function api(unitId:string,body?:unknown):Promise<Data>{
 const r=await fetch("/api/sdr/control?unitId="+encodeURIComponent(unitId),{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||"Falha no controle SDR.");return data;
}
export function SdrControl({unitId}:{unitId:string}){
 const [data,setData]=React.useState<Data|null>(null),[draft,setDraft]=React.useState<Settings|null>(null),[busy,setBusy]=React.useState(false),[error,setError]=React.useState(""),[notice,setNotice]=React.useState(""),[refresh,setRefresh]=React.useState(0);
 const load=React.useCallback(async()=>{setBusy(true);setError("");setNotice("");try{const d=await api(unitId);setData(d);setDraft(d.settings)}catch(e){setError(e instanceof Error?e.message:"Falha ao carregar.")}finally{setBusy(false)}},[unitId]);
 React.useEffect(()=>{void load()},[load]);
 const valid=!!draft&&sdrControlInput.safeParse(draft).success;
 const changed=!!data&&!!draft&&JSON.stringify(data.settings)!==JSON.stringify(draft);
 const patch=(p:Partial<Settings>)=>setDraft(s=>s?{...s,...p}:s);
 async function save(settings:Settings){
  if(!data||busy||!data.canManage||!sdrControlInput.safeParse(settings).success)return;
  setBusy(true);setError("");setNotice("");
  try{const d=await api(unitId,{unitId,revision:data.revision,settings});setData(d);setDraft(d.settings);setNotice("Configuração salva e aplicada ao motor SDR.");setRefresh(x=>x+1)}catch(e){setError(e instanceof Error?e.message:"Falha ao salvar.")}finally{setBusy(false)}
 }
 if(!data||!draft)return <Card><CardContent className="p-6 space-y-2"><p>{error||"Carregando controle da operação…"}</p>{error&&<Button variant="outline" onClick={()=>void load()}>Tentar novamente</Button>}</CardContent></Card>;
 const disabled=busy||!data.canManage;
 return <div className="space-y-4">
 <Card><CardHeader><CardTitle className="flex items-center gap-2">Operação autônoma <Badge variant={data.settings.enabled?"default":"secondary"}>{data.settings.enabled?"Habilitada":"Pausada"}</Badge></CardTitle><CardDescription>Controle exclusivo do SDR desta unidade. A pausa preserva campanhas e tarefas, e não interrompe a recepção de mensagens nem o atendimento humano.</CardDescription></CardHeader><CardContent className="flex flex-wrap items-center gap-3">
 <Button variant={data.settings.enabled?"outline":"default"} disabled={disabled} onClick={()=>{if(changed&&!window.confirm("Há alterações não salvas. Descartá-las e alterar apenas a operação?"))return;void save({...data.settings,enabled:!data.settings.enabled})}}>{data.settings.enabled?<Pause className="size-4"/>:<Play className="size-4"/>}{data.settings.enabled?"Pausar operação SDR":"Retomar operação SDR"}</Button>
 <Button variant="outline" disabled={busy} onClick={()=>{if(!changed||window.confirm("Descartar alterações não salvas?"))void load()}}><RefreshCw className="size-4"/> Atualizar</Button><span className="text-xs text-muted-foreground">Última alteração: {date(data.updatedAt)}</span>
 </CardContent></Card>
 <form className="space-y-4" onSubmit={e=>{e.preventDefault();void save(draft)}}>
 <fieldset disabled={disabled} className="space-y-4">
 <Card><CardHeader><CardTitle>Horários de atendimento da IA</CardTitle><CardDescription>Horário de Brasília. O motor respeita esta janela para ações automáticas, inclusive respostas. Mensagens recebidas fora do horário permanecem na fila.</CardDescription></CardHeader><CardContent className="space-y-4">
 <div className="flex flex-wrap gap-2">{days.map((day,i)=><Button key={day} type="button" size="sm" variant={draft.days.includes(i+1)?"default":"outline"} aria-pressed={draft.days.includes(i+1)} onClick={()=>patch({days:draft.days.includes(i+1)?draft.days.filter(d=>d!==i+1):[...draft.days,i+1].sort((a,b)=>a-b)})}>{day}</Button>)}</div>
 <div className="grid sm:grid-cols-2 gap-4">{([{label:"Início",key:"startHour",min:0,max:23},{label:"Fim",key:"endHour",min:1,max:24}] as const).map(x=><div key={x.key}><Label htmlFor={x.key}>{x.label}</Label><select id={x.key} className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={draft[x.key]} onChange={e=>patch({[x.key]:Number(e.target.value)})}>{Array.from({length:x.max-x.min+1},(_,i)=>i+x.min).map(n=><option key={n} value={n}>{hour(n)}</option>)}</select></div>)}</div>
 </CardContent></Card>
 <Card><CardHeader><CardTitle>Capacidade da unidade</CardTitle><CardDescription>Limites internos de segurança. Não representam autorização ou garantia de entrega do WhatsApp.</CardDescription></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="hourlyAttempts">Tentativas automáticas por hora</Label><Input id="hourlyAttempts" type="number" min={1} max={data.limits.hourlyAttempts} required value={draft.hourlyAttempts} onChange={e=>patch({hourlyAttempts:Number(e.target.value)})}/><p className="mt-1 text-xs text-muted-foreground">Teto técnico: {data.limits.hourlyAttempts}/h; inclui envios incertos.</p></div><div><Label htmlFor="perUnitCycle">Tarefas por ciclo de 2 minutos</Label><Input id="perUnitCycle" type="number" min={1} max={data.limits.perUnitCycle} required value={draft.perUnitCycle} onChange={e=>patch({perUnitCycle:Number(e.target.value)})}/><p className="mt-1 text-xs text-muted-foreground">Teto técnico: {data.limits.perUnitCycle} por ciclo.</p></div><div><Label htmlFor="minProactiveIntervalMinutes">Intervalo mínimo entre abordagens (minutos)</Label><Input id="minProactiveIntervalMinutes" type="number" min={0} max={60} required value={draft.minProactiveIntervalMinutes??0} onChange={e=>patch({minProactiveIntervalMinutes:Number(e.target.value)})}/><p className="mt-1 text-xs text-muted-foreground">Primeiros contatos e retornos proativos. Respostas recebidas continuam prioritárias, dentro do teto por hora.</p></div></CardContent></Card>
 <Card><CardHeader><CardTitle>Retorno e follow-up</CardTitle><CardDescription>Intervalo padrão após a primeira abordagem, quando não houver prazo explícito. Pedidos de retorno do lead, limite do agente, data da turma e janela operacional continuam valendo. Tarefas já agendadas não são reprogramadas.</CardDescription></CardHeader><CardContent><div className="max-w-xs"><Label htmlFor="firstFollowupHours">Primeiro retorno automático (horas)</Label><Input id="firstFollowupHours" type="number" min={1} max={168} required value={draft.firstFollowupHours} onChange={e=>patch({firstFollowupHours:Number(e.target.value)})}/></div></CardContent></Card>
 </fieldset>
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}{notice&&<p role="status" className="text-sm text-muted-foreground">{notice}</p>}
 {!data.canManage&&<p className="text-sm text-muted-foreground">Seu perfil pode consultar as configurações, mas não alterá-las.</p>}
 {data.canManage&&<Button type="submit" disabled={disabled||!valid||!changed}><Save className="size-4"/> {busy?"Salvando…":"Salvar configurações"}</Button>}
 </form>
 <SdrMetrics key={refresh} unitId={unitId}/>
 <Card><CardHeader><CardTitle>Histórico de alterações</CardTitle><CardDescription>Últimas dez configurações gravadas nesta unidade.</CardDescription></CardHeader><CardContent className="space-y-3">{data.history.length===0?<p className="text-sm text-muted-foreground">Nenhuma alteração registrada; padrões em uso.</p>:data.history.map(h=><div key={h.revision} className="rounded-lg border p-3 text-sm"><p className="font-medium">Versão {h.revision} · {h.actor_name??"Operador"} · {date(h.created_at)}</p><p className="text-muted-foreground text-xs mt-1">{h.settings.enabled?"Habilitada":"Pausada"} · {h.settings.days.map(d=>days[d-1]).join(", ")} · {hour(h.settings.startHour)}–{hour(h.settings.endHour)} · {h.settings.hourlyAttempts}/h · {h.settings.perUnitCycle}/ciclo · intervalo {h.settings.minProactiveIntervalMinutes??0} min · retorno {h.settings.firstFollowupHours}h</p></div>)}</CardContent></Card>
 </div>
}
