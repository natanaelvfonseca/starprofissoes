import type {SdrDecision} from "./sdr-intelligence.ts";
export type CommercialContext={course:string;price:string;city:string;state:string;date:string;task:string;maxFollowups:number;scheduledFollowups:number;hasOutbound?:boolean;openingVariant?:number};
export function commercialContext(value:unknown):CommercialContext|null{
 if(!value||typeof value!=="object")return null;
 const c=value as CommercialContext;
 if(![c.course,c.price,c.city,c.state,c.date,c.task].every(x=>typeof x==="string")||!Number.isInteger(c.maxFollowups)||!Number.isInteger(c.scheduledFollowups))return null;
 return c;
}
const normalize=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/[?!.,]+$/,"").trim();
export function formatCoursePrice(raw:string){
 if(!/^\d+(?:\.\d{1,2})?$/.test(raw))return null;
 const n=Number(raw);if(!Number.isFinite(n)||n<0||n>10000000)return null;
 return new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(n).replace(/\u00a0/g," ");
}
function dateLabel(raw:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(raw))return null;
 const [y,m,d]=raw.split("-");return d+"/"+m+"/"+y;
}
export const naturalConversationStyle=(instructions?:string)=>instructions?.includes("[ESTILO_CONVERSA_STAR_BH]")===true;
function introductory(c:CommercialContext,history:unknown,natural=false){
 if(c.hasOutbound===true)return "";
 if(c.hasOutbound===undefined&&Array.isArray(history)&&history.some(h=>h&&typeof h==="object"&&(("speaker" in h&&["assistant","human"].includes(String(h.speaker)))||("kind" in h&&h.kind==="interaction")||("decision" in h&&h.decision))))return "";
 return natural?"Oi! Aqui é o atendimento da Star Profissões. ":"Olá! Sou o assistente virtual da Star Profissões. ";
}
function result(reply:string,summary:string,action:SdrDecision["action"]="reply",hours:number|null=null,interest:SdrDecision["interest"]="medium"):SdrDecision{
 return {reply,summary,action,interest,nextFollowupHours:hours,evidence:[]};
}
// Only narrowly matched, standalone questions use verified CRM facts. Complex
// or compound objections stay with the model; never silently discard another ask.
export function directCommercialDecision(input:{context:unknown;message:string;history:unknown;summary:string;instructions?:string}):SdrDecision|null{
 const c=commercialContext(input.context);if(!c)return null;
 // Different genuine discovery questions, not cosmetic identity changes.
 // Only an untouched BH activation qualifies; never replace a conversation.
 if(c.task==="activation"&&naturalConversationStyle(input.instructions)&&c.hasOutbound===false&&Number.isSafeInteger(c.openingVariant)&&Array.isArray(input.history)&&input.history.length===0&&input.message==="Preparar primeira abordagem; não houve mensagem recebida nesta solicitação."){
  const n=c.openingVariant!;const course=c.course.trim();
  if(!course||course.length>100)return null;
  const openers=[
   `Oi! Aqui é o atendimento da Star Profissões. Você ainda tem interesse em conhecer o curso de ${course}?`,
   `Olá! Atendimento da Star Profissões por aqui. Você está pensando em começar na área de ${course} ou já trabalha nela?`,
   `Oi! Aqui é o atendimento da Star Profissões. Você gostaria de saber como funciona a próxima turma de ${course}?`,
   `Olá! Aqui é o atendimento da Star Profissões. Fazer um curso de ${course} está nos seus planos neste momento?`
  ];
  return result(openers[((n%openers.length)+openers.length)%openers.length],"Primeira abordagem sobre o interesse no curso, aguardando resposta.","reply",null,"unknown");
 }
 if(c.task!=="inbound")return null;
 const t=normalize(input.message).replace(/^(?:oi|ola|bom dia|boa tarde|boa noite)[,!. ]+/,"");
 const natural=naturalConversationStyle(input.instructions);
 const intro=introductory(c,input.history,natural),price=formatCoursePrice(c.price),date=dateLabel(c.date);
 const summary=(note:string)=>(input.summary?input.summary.slice(0,1100)+" | ":"")+note;
 // Specific requests for unverified payment terms need a direct answer,
 // not a diversion into generic qualification.
 if(price&&/^(?:(?:achei (?:muito )?caro|esta (?:muito )?caro)[,; ]+)?(?:tem desconto(?: de \d{1,2} ?%)?|consegue (?:um )?desconto(?: de \d{1,2} ?%)?|pode dar (?:um )?desconto(?: de \d{1,2} ?%)?)$/.test(t))return result(intro+"Entendo sua preocupação com o investimento. O valor cadastrado é "+price+". Não tenho um desconto confirmado; um consultor pode verificar essa condição para você.",summary("Solicitou desconto; condição depende de confirmação do consultor."));
 if(price&&/^(?:nao tenho interesse em pagar a vista[,; ]+mas quero conhecer as opcoes|quais (?:sao )?as formas de pagamento|tem parcelamento|posso parcelar|da para parcelar)$/.test(t))return result(intro+"O valor cadastrado é "+price+". As opções de pagamento e parcelamento precisam ser confirmadas por um consultor. Quer que eu encaminhe sua dúvida?",summary("Solicitou condições de pagamento; confirmação pelo consultor."));
 if(price&&/^(?:quanto (?:custa|e|fica)(?: o curso| esse curso| mesmo)?|qual (?:e )?o (?:valor|preco)(?: do curso| mesmo)?|valor(?: do curso)?|preco(?: do curso)?)$/.test(t))return result(intro+(natural?"O curso está "+price+".":"O valor cadastrado do curso de "+c.course+" é "+price+"."),summary("Perguntou pelo valor; informar preço cadastrado."));
 if(date&&/^(?:qual (?:e )?a data(?: da turma| do curso)?|quando (?:e|comeca|sera) (?:a turma|o curso)|que dia (?:e|comeca|sera) (?:a turma|o curso))$/.test(t))return result(intro+"A turma de "+c.course+" está prevista para "+date+", em "+c.city+"/"+c.state+".",summary("Perguntou pela data da turma."));
 if(/^(?:onde (?:e|sera|fica)(?: o curso| a turma)?|qual (?:e )?a cidade(?: da turma| do curso)?|em qual cidade(?: sera o curso| e a turma)?)$/.test(t))return result(intro+(natural?"A turma será em ":"A turma está cadastrada em ")+c.city+"/"+c.state+".",summary("Perguntou pela cidade da turma."));
 // Explicit affirmative enrollment, never a hypothetical question or negation.
 if(/^(?:quero (?:fazer (?:a |minha )?matricula|me matricular|garantir (?:a |minha )?vaga)|vou me matricular|decidi me matricular)(?:[, .]+(?:como (?:faco|procedo)|qual o proximo passo))?$/.test(t))return result("Vou encaminhar você à equipe comercial para continuar a matrícula.",summary("Manifestou intenção explícita de matrícula; encaminhar ao consultor."),"handoff",null,"high");
 const delay=/^(?:(?:por favor[, ]+)?(?:pode|poderia) me (?:chamar|procurar|contatar|mandar mensagem)|me (?:chama|chame|procura|procure|contate|mande mensagem)) (?:daqui a |em )?(amanha|\d{1,2} (?:dia|dias|hora|horas|semana|semanas)|uma semana|um dia|dois dias|tres dias)(?:[, ]+por favor)?$/.exec(t);
 if(delay){
  const raw=delay[1],n=/^\d+/.exec(raw),hours=raw==="amanha"||raw==="um dia"?24:raw==="dois dias"?48:raw==="tres dias"?72:raw==="uma semana"?168:n?Number(n[0])*(raw.includes("semana")?168:raw.includes("dia")?24:1):0;
  if(hours>=1&&hours<=168){
   if(c.scheduledFollowups>=c.maxFollowups)return result(intro+"Entendi. Não consigo agendar outro retorno automático para esta turma. Se preferir, um consultor poderá ajudar.",summary("Solicitou retorno; limite de follow-ups atingido."));
   return result(intro+"Combinado, podemos retomar em "+(hours%24===0?hours/24+(hours===24?" dia":" dias"):hours+" horas")+".",summary("Solicitou retorno em "+hours+" horas."),"followup",hours);
  }
 }
 return null;
}
// A conservative final check of explicitly quoted BRL amounts. Different values
// require human confirmation, even if an old note or untrusted attachment mentions them.
export function guardCommercialReply(decision:SdrDecision,input:{context:unknown;message:string;summary:string;history:unknown;instructions?:string}):SdrDecision{
 const c=commercialContext(input.context);if(!c||decision.action==="handoff"||decision.action==="close")return decision;
 // Strip only a standalone repeated identification at the very beginning,
 // never a substantive part of the reply.
 if(c.hasOutbound===true){
  const shorter=decision.reply.replace(/^(?:(?:olá|oi|bom dia|boa tarde|boa noite)[!,. ]+)?(?:sou|aqui (?:é|e)) (?:o |a )?assistente virtual da Star Profissões[.!\s]+/i,"").trim();
  if(shorter&&shorter!==decision.reply)decision={...decision,reply:shorter};
 }
 const price=formatCoursePrice(c.price);
 // An ordinary inbound question is not consent to schedule a return.
 // Preserve explicit timing requests; otherwise answer the current turn.
 const asksReturn=/\b(?:me (?:cham[ae]|chamar|procur[ae]|procurar|contate|contatar|mande mensagem|mandar mensagem)|retorn[eo]|retornar|volte a falar|falamos|falar|conversamos|conversar)\b.{0,65}\b(?:amanha|depois|mais tarde|daqui|em \d+|semana|dia|hora|mes)\b|\b(?:amanha|mais tarde|daqui a \d+)\b/.test(normalize(input.message));
 if(c.task==="inbound"&&decision.action==="followup"&&!asksReturn){
  const promises=/\b(?:vou|vamos|posso|podemos|irei)\b.{0,45}\b(?:retornar|chamar|procurar|contatar|entrar em contato|agendar)\b.{0,65}\b(?:amanha|depois|daqui|mais tarde|hora|dia|semana)\b/.test(normalize(decision.reply));
  decision={...decision,action:"reply",nextFollowupHours:null,...(promises?{reply:introductory(c,input.history,naturalConversationStyle(input.instructions))+"Se quiser, posso esclarecer suas dúvidas sobre a turma.",evidence:[]}:{}),summary:(decision.summary||input.summary).slice(0,1380)+" | Aguardando resposta do interessado, sem retorno agendado."};
 }
 const amounts=[...decision.reply.matchAll(/R\$\s*(\d+(?:\.\d{3})*(?:,\d{1,2})?)/gi)].map(m=>Number(m[1].replace(/\./g,"").replace(",",".")));
 if(amounts.length&&(!price||amounts.some(n=>n!==Number(c.price)))){
  return {...decision,action:"reply",nextFollowupHours:null,reply:introductory(c,input.history,naturalConversationStyle(input.instructions))+(price?"O valor cadastrado é "+price+". ":"")+"Para confirmar outras condições comerciais, um consultor poderá ajudar.",summary:((input.summary||"").slice(0,1050)+" | Condição comercial requer confirmação humana.").slice(0,1500),evidence:[]};
 }
 return decision;
}
