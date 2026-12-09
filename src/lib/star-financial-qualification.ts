export const stages=["new","waiting","responded","interested","secretary","agreement","settled","no_return","disputed","wrong_number","suspended","payment_review"] as const;
export type Stage=typeof stages[number];
export const stageLabels:Record<Stage,string>={new:"Aguardando primeiro contato",waiting:"Aguardando resposta",responded:"Respondeu",interested:"Interessado em negociar",secretary:"Com a secretaria",agreement:"Acordo realizado",settled:"Regularizado",no_return:"Sem retorno",disputed:"Débito contestado",wrong_number:"Número incorreto",suspended:"Contato suspenso",payment_review:"Pagamento a conferir"};
export function isStage(v:unknown):v is Stage{return typeof v==="string"&&stages.includes(v as Stage);}
export type QualificationFacts={stage:Stage|null;stageAt:string|null;lastInbound:string|null;lastOutbound:string|null;outboundCount:number;financialStatus:string;reviewReasons:string[]};
export function qualificationStatus(f:QualificationFacts,now=Date.now()){
 let stage=f.stage??"new";
 const inbound=f.lastInbound?Date.parse(f.lastInbound):0;
 const outbound=f.lastOutbound?Date.parse(f.lastOutbound):0;
 const stageAt=f.stageAt?Date.parse(f.stageAt):0;
 if((stage==="new"||stage==="waiting"||stage==="no_return")&&inbound>stageAt)stage="responded";
 else if(stage==="new"&&outbound>stageAt)stage="waiting";
 const blocked=f.financialStatus!=="open"||f.reviewReasons.length>0;
 const eligible=!blocked&&stage==="waiting"&&f.outboundCount>0&&f.outboundCount<3&&outbound>0&&inbound<outbound;
 const nextReview=eligible?new Date(outbound+(f.outboundCount===1?3:7)*86400000).toISOString():null;
 return {stage,nextReview,reviewDue:!!nextReview&&Date.parse(nextReview)<=now,contactPaused:blocked||!["new","waiting"].includes(stage)||f.outboundCount>=3,attempts:f.outboundCount};
}
export function allowedStageChange(from:Stage,to:Stage,manager:boolean,financialStatus:string){
 if(to==="settled"&&financialStatus!=="paid")return false;
 if(from===to)return true;
 const locked:Stage[]=["secretary","agreement","settled","no_return","disputed","wrong_number","suspended","payment_review"];
 if(locked.includes(from)&&["new","waiting","responded","interested"].includes(to))return manager;
 return true;
}
