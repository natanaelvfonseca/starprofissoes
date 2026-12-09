import type {Stage} from "./star-financial-qualification.ts";
export type DailyCategory="new"|"contacted"|"responded"|"secretary"|"closed"|"review";
export type DailyFacts={stage:Stage;attempts:number;hasPriorContact:boolean;hasInbound:boolean;hasPromise:boolean;reviewReasons:string[];possibleIdentityOverlap:boolean;financialStatus:string};
export const dailyLabels:Record<DailyCategory,string>={new:"Sem contato registrado",contacted:"Contato já registrado",responded:"Resposta ou interesse registrado",secretary:"Com a secretaria",closed:"Encerrado / acordo",review:"Conferência necessária"};
export function classifyDailyRecord(f:DailyFacts):DailyCategory{
 if(f.stage==="secretary")return "secretary";
 if(["agreement","settled"].includes(f.stage)||["paid","cancelled"].includes(f.financialStatus))return "closed";
 if(f.possibleIdentityOverlap||f.reviewReasons.length||f.financialStatus!=="open"||["no_return","disputed","wrong_number","suspended","payment_review"].includes(f.stage)||f.hasPromise)return "review";
 if(f.hasInbound||["responded","interested"].includes(f.stage))return "responded";
 if(f.hasPriorContact||f.attempts>0||f.stage==="waiting")return "contacted";
 return "new";
}
export function normalizedName(name:string){return name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase().replace(/\s+/g," ");}
export function saoPauloDay(now=new Date()){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
 const part=(type:string)=>parts.find(p=>p.type===type)?.value;
 return [part("year"),part("month"),part("day")].join("-");
}
export const emptyDailyCounts=()=>({new:0,contacted:0,responded:0,secretary:0,closed:0,review:0,followupReview:0,newlyImported:0});
export function qualificationTemplate(language:"pt"|"es",verified:boolean){
 if(!verified)return language==="es"?"Hola, soy la asistente del departamento financiero de Star Profissões. ¿Podés confirmar si sos la persona responsable de la inscripción?":"Olá, sou a assistente do departamento financeiro da Star Profissões. Poderia confirmar se você é a pessoa responsável pela matrícula?";
 return language==="es"?"Identificamos un saldo pendiente correspondiente a tu inscripción. Para regularizarlo directamente con la escuela, indicá la modalidad que preferís: 1. Pago al contado. 2. Negociación en cuotas.":"Identificamos uma pendência financeira vinculada à sua matrícula. Para regularizar diretamente com a escola, informe a modalidade de pagamento pretendida: 1. À vista. 2. Negociação parcelada.";
}
