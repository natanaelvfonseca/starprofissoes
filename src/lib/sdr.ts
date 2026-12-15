import type {UserRole} from "./auth-types.ts";
export const SDR_MAX_ROWS=2000;
export const SDR_MAX_FILE_BYTES=2_000_000;
export const SDR_GOALS=["activation","reactivation","followup"] as const;
export type SdrGoal=(typeof SDR_GOALS)[number];
export const SDR_GOAL_LABELS:Record<SdrGoal,string>={activation:"Ativação",reactivation:"Recuperação",followup:"Follow-up"};
export const SDR_STATES=["review","excluded","ready","contacted","conversation","followup","qualified","transferred","closed"] as const;
export type SdrState=(typeof SDR_STATES)[number];
export const SDR_STATE_LABELS:Record<SdrState,string>={review:"Em revisão",excluded:"Não elegível",ready:"Aguardando ativação",contacted:"Abordados",conversation:"Em conversa",followup:"Follow-up",qualified:"Qualificados",transferred:"Transferidos",closed:"Encerrados"};
export const SDR_REASON_LABELS:Record<string,string>={new:"Novo contato; verificar permissão",existing:"Lead existente; revisar histórico",assigned:"Responsável comercial vinculado",enrolled:"Já matriculado",ambiguous:"Mais de um cadastro correspondente",invalid:"Nome ou telefone inválido",duplicate:"Duplicado na lista"};
// SDR access is independent of the financial module.
export function canAccessSdr(role:UserRole){return ["DEV","CEO","DIRETOR","MARKETING","GERENTE"].includes(role)}
export function canonicalSdrPhone(value:unknown):string|null{
 if(typeof value!=="string")return null;
 // CRM CSV export escapes +numbers as '+numbers to prevent spreadsheet formulas.
 const raw=value.trim().replace(/^'(?=\+[0-9])/,"");
 if(!/^\+?[0-9 ().-]+$/.test(raw))return null;
 const digits=raw.replace(/\D/g,"");const full=digits.length===10||digits.length===11?"55"+digits:digits;
 return /^55[1-9][0-9](?:[2-5][0-9]{7}|9[0-9]{8})$/.test(full)?full:null;
}
export type SdrImportRow={fullName:string;phone:string;observations:string};
export type SdrCrmMatch={id:string;stage:string;assigned:boolean};
export function classifySdrMatch(matches:SdrCrmMatch[]){
 if(matches.length>1)return {state:"excluded" as const,reason:"ambiguous",leadId:null};
 const m=matches[0];
 if(!m)return {state:"review" as const,reason:"new",leadId:null};
 if(m.stage==="Matriculado")return {state:"excluded" as const,reason:"enrolled",leadId:m.id};
 if(m.assigned)return {state:"excluded" as const,reason:"assigned",leadId:m.id};
 return {state:"review" as const,reason:"existing",leadId:m.id};
}
export function prepareSdrRows(rows:readonly SdrImportRow[]){
 const contacts:Array<{fullName:string;phone:string;observations:string;row:number}>=[];
 let invalid=0,duplicates=0;const seen=new Set<string>();
 rows.forEach((r,i)=>{
  const phone=canonicalSdrPhone(r.phone);const fullName=typeof r.fullName==="string"?r.fullName.trim().slice(0,250):"";
  if(!phone||!fullName){invalid++;return}
  if(seen.has(phone)){duplicates++;return}
  seen.add(phone);contacts.push({fullName,phone,observations:typeof r.observations==="string"?r.observations.trim().slice(0,2000):"",row:i+2});
 });
 return {contacts,invalid,duplicates};
}
