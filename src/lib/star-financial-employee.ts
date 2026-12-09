export type EmployeePolicy={maxInstallments:number;maxDiscountPct:number};
export type EmployeeCase={status:string;sourceStatus:string|null;amount:number|null;currency:string;dueDate:string|null;reviewReasons:string[];hasPromise:boolean};
export type EmployeeIntent="review"|"full"|"installments";
export type EmployeeRequest={intent:EmployeeIntent;installments:number;discountPct:number;language:"pt"|"es";verified:boolean};
export const defaultEmployeePolicy:EmployeePolicy={maxInstallments:1,maxDiscountPct:0};
export function parseEmployeePolicy(raw:unknown):EmployeePolicy|null{
 if(!raw||typeof raw!=="object")return null;
 const r=raw as Record<string,unknown>;
 if(typeof r.maxInstallments!=="number"||!Number.isInteger(r.maxInstallments)||r.maxInstallments<1||r.maxInstallments>24||typeof r.maxDiscountPct!=="number"||!Number.isInteger(r.maxDiscountPct)||r.maxDiscountPct<0||r.maxDiscountPct>100)return null;
 return {maxInstallments:r.maxInstallments,maxDiscountPct:r.maxDiscountPct};
}
export function parseEmployeeRequest(raw:unknown):EmployeeRequest|null{
 if(!raw||typeof raw!=="object")return null;
 const r=raw as Record<string,unknown>;
 if(typeof r.intent!=="string"||!["review","full","installments"].includes(r.intent)||(r.language!=="pt"&&r.language!=="es")||typeof r.verified!=="boolean"||typeof r.installments!=="number"||!Number.isInteger(r.installments)||r.installments<1||r.installments>24||typeof r.discountPct!=="number"||!Number.isInteger(r.discountPct)||r.discountPct<0||r.discountPct>100)return null;
 return {intent:r.intent as EmployeeIntent,language:r.language,verified:r.verified,installments:r.installments,discountPct:r.discountPct};
}
export function buildEmployeeRecommendation(c:EmployeeCase,p:EmployeePolicy,r:EmployeeRequest){
 const blockers=[...c.reviewReasons];
 if(c.status!=="open"||c.sourceStatus==="not_returned")blockers.push("Situação financeira não confirmada.");
 if(c.amount===null||!Number.isFinite(c.amount)||c.amount<=0||!["BRL","ARS"].includes(c.currency))blockers.push("Saldo ou moeda precisam de conferência.");
 if(!r.verified)blockers.push("Operador deve confirmar a identidade do responsável e conciliar o saldo.");
 if(c.hasPromise)blockers.push("Já existe promessa registrada; revise o compromisso anterior antes de propor novo acordo.");
 const count=r.intent==="installments"?r.installments:1;
 if(count>p.maxInstallments||r.discountPct>p.maxDiscountPct)blockers.push("Condição fora da política autorizada.");
 const reasons=[...new Set(blockers)];
 const reminders=["Não afirmar atraso sem vencimento informado.","Não confirmar pagamento sem conciliação.","Nenhuma proposta é um acordo aceito; aprovação humana obrigatória."];
 if(r.intent==="review"||reasons.length)return {stage:"review" as const,reasons,reminders,proposal:null};
 const originalCents=Math.round(c.amount!*100);
 const totalCents=Math.round(originalCents*(100-r.discountPct)/100);
 if(totalCents<count)return {stage:"review" as const,reasons:["Valor final insuficiente para parcelas positivas."],reminders,proposal:null};
 const base=Math.floor(totalCents/count), remainder=totalCents%count;
 const schedule=Array.from({length:count},(_,i)=>base+(i<remainder?1:0));
 return {stage:"draft" as const,reasons,reminders,proposal:{currency:c.currency,originalCents,totalCents,discountPct:r.discountPct,schedule}};
}
